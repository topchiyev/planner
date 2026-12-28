/* eslint-disable no-await-in-loop -- Commands share one MongoDB transaction/session. */
const { isDeepStrictEqual } = require('node:util');

const { check } = require('./errors');
const { parse, inputs } = require('./interview-input');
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
const members = async (ctx) => (await ctx.all('member')).map(({ userId }) => userId);
const mention = async (ctx, ids, data) => {
  if (!ids.length) return;
  const allowed = new Set(await members(ctx));
  check(
    ids.every((id) => allowed.has(id)),
    400,
    'Mention current members only',
  );
  ctx.alert(ids, 'mention', data);
};
const responses = (ctx, question) =>
  ctx.all('answer', {
    questionId: question.id,
    promptVersion: question.promptVersion,
  });
const notifyReopen = (ctx, question, answers) => {
  if (answers.length)
    ctx.alert(
      answers.map(({ userId }) => userId),
      'reopen',
      { questionId: question.id },
    );
};

const saveTopic = async (ctx, data) => {
  const previous = data.id ? await target(ctx, 'topic', data.id) : null;
  return ctx.put('topic', { introduction: '', position: 0, ...previous, ...data });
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
  await target(ctx, 'topic', topicId);
  if (parentId) {
    const parent = await target(ctx, 'question', parentId);
    check(parent.topicId === topicId, 400, 'Parent belongs to another topic');
    check(parent.state !== 'draft' || next.state === 'draft', 409, 'Unpublished parent');
  }
  if (previous && (topicId !== previous.topicId || parentId !== previous.parentId)) {
    const branch = await subtree(ctx, previous);
    check(!branch.some(({ id }) => id === parentId), 400, 'Cyclic move');
    if (topicId !== previous.topicId) {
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

const saveQuestion = async (ctx, { id, reopen, ...fields }) => {
  const q = id ? await target(ctx, 'question', id) : null;
  const next = {
    state: 'draft',
    promptVersion: 1,
    position: 0,
    parentId: null,
    needsReview: false,
    conclusion: null,
    reason: '',
    replacementId: null,
    ...q,
    ...fields,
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
    notifyReopen(ctx, q, await responses(ctx, q));
    Object.assign(next, {
      state: 'open',
      promptVersion: q.promptVersion + 1,
      conclusion: null,
      needsReview: false,
      reason: 'Prompt changed',
    });
  }
  return place(ctx, q, next);
};

const publishQuestions = async (ctx, { questionIds }) => {
  active(ctx);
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
    questions.push(q);
  }
  const results = [];
  for (let i = 0; i < questions.length; i += 1) {
    results.push(await ctx.put('question', { ...questions[i], state: 'open' }));
  }
  return results;
};

const notifyPublished = async (ctx, results) => {
  if (results.length) {
    ctx.alert(await members(ctx), 'publish', {
      count: results.length,
      topicIds: [...new Set(results.map((q) => q.topicId))],
    });
  }
};

const publish = async (ctx, data) => {
  const results = await publishQuestions(ctx, data);
  await notifyPublished(ctx, results);
  return results;
};

const batch = async (ctx, { items }) => {
  const size = items.reduce((total, { data }) => total + (data.questionIds?.length ?? 1), 0);
  check(size <= 20, 400, 'At most 20 question operations');
  const results = [];
  const published = [];
  for (let i = 0; i < items.length; i += 1) {
    const { action, data } = items[i];
    if (action === 'publish') {
      const group = await publishQuestions(ctx, data);
      results.push(group);
      published.push(...group);
    } else {
      results.push(await saveQuestion(ctx, data));
    }
  }
  await notifyPublished(ctx, published);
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
      await ctx.put('question', { ...child, state: 'obsolete', reason, needsReview: false });
    }
  }
  return ctx.put('question', {
    ...q,
    state: 'obsolete',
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
  await mention(ctx, mentionUserIds, { questionId });
  if (state === 'obsolete') return retire(ctx, q, data);
  if (state === 'clarification') {
    return ctx.put('question', { ...q, state, reason, needsReview: false });
  }
  const answers = await responses(ctx, q);
  if (state === 'open') {
    check(q.state !== 'open', 409, 'Already open');
    notifyReopen(ctx, q, answers);
    return ctx.put('question', {
      ...q,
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
  return ctx.put('question', { ...q, state, reason, conclusion, needsReview: false });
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
  await mention(ctx, mentionUserIds, link);
  if (!previous && !mentionUserIds.includes(response.userId))
    ctx.alert([response.userId], 'comment', link);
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
    async (ctx, data) => handler(ctx, parse(inputs[name], data)),
  ]),
);

module.exports = { commands, progress, questionPage, listDrafts, getDraft, saveDraft };
