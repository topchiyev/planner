/* eslint-disable no-await-in-loop -- Commands share one MongoDB transaction/session. */
const { isDeepStrictEqual } = require('node:util');

const { check } = require('./errors');
const { parse, inputs } = require('./interview-input');
const targeting = require('./targeting');
const attention = require('./attention');
const {
  listDrafts,
  getDraft,
  saveDraft,
  consumeDraft,
  currentPrompt,
} = require('./interview-drafts');
const { live, progress, questionPage } = require('./interview-page');

const target = async (ctx, kind, id) => {
  const record = await ctx.get(kind, id);
  check(record, 404, `Unknown ${kind}`);
  return record;
};
const active = (ctx) => check(ctx.discovery.status === 'active', 409, 'Interview inactive');
const responses = (ctx, question) =>
  ctx.all('answer', {
    questionId: question.id,
    promptVersion: question.promptVersion,
  });

const saveTopic = async (ctx, { defaultRespondents, ...data }) => {
  const previous = data.id ? await target(ctx, 'topic', data.id) : null;
  const next = {
    introduction: '',
    position: 0,
    defaultRespondents: { mode: 'everyone' },
    ...previous,
    ...data,
  };
  if (defaultRespondents) next.defaultRespondents = await ctx.targeting.bind(defaultRespondents);
  return ctx.put('topic', next);
};

const setRespondents = async (ctx, { questionId, respondents, eligibilityToken }) => {
  await ctx.targeting.preview(eligibilityToken);
  const q = await target(ctx, 'question', questionId);
  ctx.attention.edit(questionId);
  if (q.state !== 'draft') {
    active(ctx);
    check(live(q) && q.state !== 'resolved', 409, 'Question is closed');
    check(respondents.mode !== 'topic', 400, 'Choose a concrete audience');
  } else if (respondents.mode === 'topic') await ctx.targeting.inherit(q.topicId);
  const next = await ctx.put('question', {
    ...q,
    respondents: await ctx.targeting.bind(respondents),
    respondentSource: null,
  });
  if (q.state !== 'draft') ctx.attention.record('assign', next, q);
  return next;
};

// A flat walk also handles follow-ups deeper than the JS call stack.
const subtree = async (ctx, root) => {
  const children = new Map();
  (await ctx.all('question', { topicId: root.topicId })).forEach((q) => {
    if (!children.has(q.parentId)) children.set(q.parentId, []);
    children.get(q.parentId).push(q);
  });
  const branch = [root];
  const seen = new Set();
  for (let i = 0; i < branch.length; i += 1) {
    const { id } = branch[i];
    check(!seen.has(id), 409, 'Cyclic question tree');
    seen.add(id);
    children.get(id)?.forEach((child) => branch.push(child));
  }
  return branch;
};

const place = async (ctx, previous, next) => {
  const { topicId, parentId } = next;
  if (next.respondents?.mode === 'topic' && previous?.topicId !== topicId) {
    await ctx.targeting.inherit(topicId);
  } else await target(ctx, 'topic', topicId);
  if (parentId) {
    const parent = await target(ctx, 'question', parentId);
    check(parent.topicId === topicId, 400, 'Parent belongs to another topic');
    check(parent.state !== 'draft' || next.state === 'draft', 409, 'Unpublished parent');
  }
  if (previous && (topicId !== previous.topicId || parentId !== previous.parentId)) {
    const branch = await subtree(ctx, previous);
    check(!branch.some(({ id }) => id === parentId), 400, 'Cyclic move');
    if (topicId !== previous.topicId) {
      if (branch.some((child, i) => i > 0 && child.respondents?.mode === 'topic'))
        await ctx.targeting.inherit(topicId);
      for (let i = 1; i < branch.length; i += 1) {
        await ctx.put('question', { ...branch[i], topicId });
      }
    }
  }
  return ctx.put('question', next);
};

const moveQuestion = async (ctx, { questionId, topicId, position, parentId = null }) => {
  const q = await target(ctx, 'question', questionId);
  return place(ctx, q, { ...q, topicId, position, parentId });
};

const saveQuestion = async (ctx, { id, reopen, respondents, ...fields }) => {
  const q = id ? await target(ctx, 'question', id) : null;
  if (respondents && q) {
    check(q.state === 'draft', 409, 'Use Change respondents on published questions');
    ctx.attention.edit(id);
    if (respondents.mode === 'topic' && fields.topicId === q.topicId)
      await ctx.targeting.inherit(q.topicId);
  }
  const next = {
    state: 'draft',
    promptVersion: 1,
    position: 0,
    parentId: null,
    needsReview: false,
    conclusion: null,
    reason: '',
    replacementId: null,
    respondents: { mode: q ? 'everyone' : 'topic' },
    respondentSource: null,
    clarification: null,
    ...q,
    ...fields,
    ...(respondents && { respondents: await ctx.targeting.bind(respondents) }),
  };
  const choice = ['single', 'multiple'].includes(next.type);
  next.options = fields.options ?? (choice && q?.type === next.type ? q.options : []);
  check(choice ? next.options.length >= 2 : !next.options.length, 400, 'Invalid question options');
  check(next.state !== 'obsolete', 409, 'Retired question');
  if (
    live(next) &&
    (q.prompt !== next.prompt ||
      q.type !== next.type ||
      !isDeepStrictEqual(q.options, next.options))
  ) {
    active(ctx);
    check(reopen, 409, 'Explicitly reopen to change the published question');
    ctx.attention.record('reopen', next, q);
    Object.assign(next, {
      clarification: null,
      state: 'open',
      promptVersion: q.promptVersion + 1,
      conclusion: null,
      needsReview: false,
      reason: 'Prompt changed',
    });
  }
  return place(ctx, q, next);
};

const publish = async (ctx, { questionIds, eligibilityToken }) => {
  active(ctx);
  await ctx.targeting.preview(eligibilityToken);
  const selected = new Set(questionIds);
  const questions = [];
  for (let i = 0; i < questionIds.length; i += 1) {
    const q = await target(ctx, 'question', questionIds[i]);
    check(q.state === 'draft', 409, 'Already published');
    // Published ancestors are already visible by induction; every selected parent is checked too.
    if (q.parentId && !selected.has(q.parentId)) {
      const parent = await target(ctx, 'question', q.parentId);
      check(parent.state !== 'draft', 409, 'Publish the parent first');
    }
    questions.push({ ...q, ...(await ctx.targeting.freeze(q)), state: 'open' });
  }
  const results = [];
  for (let i = 0; i < questions.length; i += 1) {
    const published = await ctx.put('question', questions[i]);
    ctx.attention.record('publish', published);
    results.push(published);
  }
  return results;
};

const batch = async (ctx, { items, eligibilityToken }) => {
  const size = items.reduce((total, { data }) => total + (data.questionIds?.length ?? 1), 0);
  check(size <= 20, 400, 'At most 20 question operations');
  const results = [];
  await ctx.targeting.preview(eligibilityToken);
  const operations = { saveQuestion, setRespondents, publish };
  for (let i = 0; i < items.length; i += 1) {
    const { action, data } = items[i];
    results.push(await operations[action](ctx, data));
  }
  return results;
};

const retire = async (ctx, q, { branch, replacementId, reason }) => {
  const retiring = branch ? await subtree(ctx, q) : [q];
  if (replacementId) {
    const replacement = await target(ctx, 'question', replacementId);
    check(
      live(replacement) && !retiring.some(({ id }) => id === replacementId),
      400,
      'Invalid replacement',
    );
  }
  // Only retire published descendants; drafts must stay out of interview history.
  for (let i = 1; i < retiring.length; i += 1) {
    const child = retiring[i];
    if (live(child)) {
      await ctx.put('question', {
        ...child,
        state: 'obsolete',
        reason,
        needsReview: false,
        clarification: null,
      });
    }
  }
  return ctx.put('question', {
    ...q,
    state: 'obsolete',
    clarification: null,
    reason,
    needsReview: false,
    replacementId: replacementId ?? null,
  });
};

const transition = async (ctx, data) => {
  const { questionId, state, conclusion, mentionUserIds } = data;
  const q = await target(ctx, 'question', questionId);
  check(live(q), 409, 'Question is not live');
  check((state === 'resolved') === Boolean(conclusion));
  check(state === 'obsolete' || (!data.branch && !data.replacementId));
  const reason = data.reason ?? conclusion?.reason ?? '';
  check(reason || (state === 'resolved' && q.state !== 'resolved'), 400, 'Provide a reason');
  check(state === 'clarification' || !data.clarificationUserIds);
  ctx.attention.mention(mentionUserIds, { questionId });
  if (state === 'obsolete') return retire(ctx, q, data);
  if (state === 'clarification') {
    let clarification = null;
    if (data.clarificationUserIds) {
      const { userIds, membershipRevisions } = await ctx.targeting.bind({
        mode: 'selected',
        userIds: data.clarificationUserIds,
      });
      clarification = {
        userIds,
        membershipRevisions,
        revision: ctx.revision,
        promptVersion: q.promptVersion,
      };
    }
    const saved = await ctx.put('question', {
      ...q,
      state,
      reason,
      clarification,
      needsReview: false,
    });
    if (clarification) ctx.attention.record('clarify', saved);
    return saved;
  }
  const answers = await responses(ctx, q);
  if (state === 'open') {
    check(q.state !== 'open', 409, 'Already open');
    ctx.attention.record('reopen', q, q, answers);
    return ctx.put('question', {
      ...q,
      clarification: null,
      state: answers.length ? 'answered' : 'open',
      reason,
      conclusion: null,
      needsReview: false,
    });
  }
  const revisions = new Map(answers.map((answer) => [answer.id, answer.revision]));
  conclusion.evidence.forEach(({ answerId, revision }) => {
    check(revisions.get(answerId) === revision, 409, 'Cite current responses to this question');
    revisions.delete(answerId);
  });
  return ctx.put('question', {
    ...q,
    state,
    reason,
    conclusion,
    clarification: null,
    needsReview: false,
  });
};

const answer = async (ctx, { draftVersion, ...fields }) => {
  // Submissions replace the author's response; drafts preserve incomplete input as entered.
  const data = { text: '', choices: [], alternative: '', explanation: '', fileIds: [], ...fields };
  const { questionId, promptVersion, choices, alternative, text, fileIds } = data;
  const q = await target(ctx, 'question', questionId);
  currentPrompt(q, data);
  const options = q.type === 'yesNo' ? ['yes', 'no'] : q.options;
  check(
    choices.every((value) => options.includes(value)),
    400,
    'Unknown choice',
  );
  check(q.type === 'multiple' || choices.length <= 1, 400, 'Select only one choice');
  check(q.type === 'text' || !text.trim(), 400, 'Use an alternative for a choice question');
  const prescribed = q.type === 'text' ? text.trim() : choices.length;
  check(
    Boolean(prescribed) !== Boolean(alternative.trim()),
    400,
    'Provide an answer or alternative',
  );
  if (draftVersion !== undefined)
    check(ctx.channel === 'browser', 403, 'Browser drafts are private');
  const userId = ctx.user.id;
  const [previous] = await ctx.all('answer', { questionId, promptVersion, userId });
  if (draftVersion !== undefined) {
    await consumeDraft(ctx, questionId, promptVersion, draftVersion, previous?.revision);
  }
  // Include an empty list when a revision removes the last attachment.
  // eslint-disable-next-line global-require
  await require('./files').attach(ctx, fileIds, questionId);
  const saved = await ctx.put('answer', {
    ...previous,
    ...data,
    userId,
    prompt: q.prompt,
    options: q.options,
  });
  if (q.state === 'open') await ctx.put('question', { ...q, state: 'answered' });
  if (q.state === 'resolved' && !q.needsReview) {
    await ctx.put('question', { ...q, needsReview: true });
  }
  return saved;
};

const comment = async (ctx, { id, answerId, text, mentionUserIds }) => {
  const previous = id ? await target(ctx, 'comment', id) : null;
  if (previous) {
    check(previous.userId === ctx.user.id, 403, 'Only the author may edit');
    check(previous.answerId === answerId);
  }
  const response = await target(ctx, 'answer', answerId);
  const link = { answerId, questionId: response.questionId };
  ctx.attention.mention(mentionUserIds, link);
  if (!previous && response.userId !== ctx.user.id && !mentionUserIds.includes(response.userId)) {
    const members = await ctx.targeting.load();
    ctx.targeting.guard([response.userId]);
    if (members.get(response.userId)?.eligible) ctx.alert([response.userId], 'comment', link);
  }
  return ctx.put('comment', { ...previous, userId: ctx.user.id, answerId, text, mentionUserIds });
};

const removeComment = async (ctx, { commentId }) => {
  const previous = await target(ctx, 'comment', commentId);
  check(
    previous.userId === ctx.user.id || ctx.isManager,
    403,
    'Only the author or manager may remove',
  );
  await ctx.remove('comment', commentId);
  return previous;
};

const handlers = {
  saveTopic,
  saveQuestion,
  setRespondents,
  publish,
  moveQuestion,
  transition,
  batch,
  answer,
  comment,
  removeComment,
};
const commands = Object.fromEntries(
  Object.entries(handlers).map(([name, handler]) => [
    name,
    async (ctx, data) => {
      const command = { ...ctx, targeting: targeting(ctx) };
      command.attention = attention(command, name === 'batch');
      const result = await handler(command, parse(inputs[name], data));
      await command.attention.flush();
      await command.targeting.lock();
      return command.targeting.publicResult(result);
    },
  ]),
);

module.exports = { commands, progress, questionPage, listDrafts, getDraft, saveDraft };
