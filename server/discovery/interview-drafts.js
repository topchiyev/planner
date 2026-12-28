const { z } = require('zod');

const mongo = require('../db/mongo');
const { scope } = require('./access');
const { check } = require('./errors');
const { parse, draft, id } = require('./interview-input');
const { live, pageInput } = require('./interview-page');

const currentPrompt = (question, content) => {
  check(live(question), 409, 'Question is not accepting answers');
  check(
    question.promptVersion === content.promptVersion,
    409,
    'Question changed; refresh before saving',
  );
};

const draftInput = draft.extend({ baseAnswerRevision: z.int().nonnegative().optional() });
const drafts = () => mongo.collection('discovery_draft');
const key = (user, discoveryId, questionId) => ({ discoveryId, questionId, userId: user.id });
const conflict = (ok) => check(ok, 409, 'Draft changed; refresh before saving');

const withActiveMember = (user, discoveryId, work) =>
  mongo.transaction(async () => {
    parse(id, discoveryId);
    const { discovery, isMember } = await scope(user, discoveryId);
    check(isMember, 403, 'Membership required');
    check(discovery.status === 'active', 409, 'Interview inactive');
    return work();
  });

const listDrafts = (user, discoveryId, query) =>
  withActiveMember(user, discoveryId, async () => {
    const { after, limit } = parse(pageInput, query);
    const filter = { discoveryId, userId: user.id, content: { $exists: true } };
    if (after) filter.questionId = { $gt: after };
    const rows = await drafts()
      .find(filter, { ...mongo.sessionOptions(), projection: { _id: 0, questionId: 1 } })
      .sort({ questionId: 1 })
      .limit(limit + 1)
      .toArray();
    const items = rows.slice(0, limit).map(({ questionId }) => questionId);
    return rows.length > limit ? { items, next: items[limit - 1] } : { items };
  });

const withDraft = (user, discoveryId, questionId, work) =>
  withActiveMember(user, discoveryId, async () => {
    parse(id, questionId);
    const question = await mongo
      .collection('discovery_question')
      .findOne({ _id: questionId, discoveryId }, mongo.sessionOptions());
    check(question && live(question), 404, 'Question unavailable');
    return work(key(user, discoveryId, questionId), question);
  });

const getDraft = (user, discoveryId, questionId) =>
  withDraft(user, discoveryId, questionId, async (filter) => ({
    item: await drafts().findOne(
      { ...filter, content: { $exists: true } },
      {
        ...mongo.sessionOptions(),
        projection: { _id: 0, version: 1, content: 1, baseAnswerRevision: 1 },
      },
    ),
  }));

const saveDraft = (user, discoveryId, questionId, data) =>
  withDraft(user, discoveryId, questionId, async (filter, question) => {
    const { version, content, baseAnswerRevision } = parse(draftInput, data);
    check(!content.questionId || content.questionId === questionId);
    currentPrompt(question, content);
    // A snapshot read alone cannot conflict with deleting the workspace. Write
    // and clear a transient guard before inserting even the very first draft.
    const head = mongo.collection('discovery');
    const lock = await head.updateOne(
      { _id: discoveryId },
      { $set: { draftLock: true } },
      mongo.sessionOptions(),
    );
    conflict(lock.matchedCount);
    await head.updateOne(
      { _id: discoveryId },
      { $unset: { draftLock: '' } },
      mongo.sessionOptions(),
    );
    // Ordinary edits keep the original baseline, even after an independent submission.
    const previous = await drafts().findOne(filter, mongo.sessionOptions());
    conflict(version ? previous?.content && previous.version === version : !previous?.content);
    const original = previous?.baseAnswerRevision ?? 0;
    let base = baseAnswerRevision ?? original;
    if (!version || base !== original) {
      const answer = await mongo
        .collection('discovery_answer')
        .findOne(
          { ...filter, promptVersion: content.promptVersion },
          { ...mongo.sessionOptions(), projection: { revision: 1 } },
        );
      const current = answer?.revision ?? 0;
      // Preserve an older client view if a submission raced the first autosave.
      base = baseAnswerRevision ?? current;
      conflict(version ? base === current : base <= current);
    }
    const item = { version: (previous?.version ?? 0) + 1, content, baseAnswerRevision: base };
    if (!previous) {
      try {
        await drafts().insertOne(
          { _id: [discoveryId, user.id, questionId].join(':'), ...filter, ...item },
          mongo.sessionOptions(),
        );
      } catch (error) {
        conflict(error.code !== 11000);
        throw error;
      }
    } else {
      const result = await drafts().updateOne(
        { ...filter, version: previous.version },
        { $set: item },
        mongo.sessionOptions(),
      );
      conflict(result.matchedCount);
    }
    return { item };
  });

// Called only inside the shared answer transaction. Never source any answer fields from a draft.
const consumeDraft = async (ctx, questionId, promptVersion, version, revision) => {
  // Keep only the private version counter so that an older tab cannot reuse
  // its version after submission and recreation (the ABA problem).
  const result = await drafts().updateOne(
    {
      ...key(ctx.user, ctx.discovery.id, questionId),
      version,
      'content.promptVersion': promptVersion,
      // Legacy drafts have no known baseline; never assume they saw an existing answer.
      baseAnswerRevision: revision || { $in: [0, null] },
    },
    { $unset: { content: '', baseAnswerRevision: '' } },
    mongo.sessionOptions(),
  );
  conflict(result.matchedCount);
};

module.exports = { listDrafts, getDraft, saveDraft, consumeDraft, currentPrompt };
