/* eslint-disable no-await-in-loop -- One transaction session for the entire batch. */
const { check } = require('./errors');

const includes = (selection, id, revision) => {
  const index = selection?.userIds?.indexOf(id);
  return index >= 0 && selection.membershipRevisions?.[index] === revision;
};

const recipients = async (ctx, members, { type, before, priorAnswers }, question) => {
  const { respondents, clarification, id: questionId } = question;
  if (type === 'clarify') return clarification.userIds;
  if (respondents?.mode === 'selected') {
    ctx.targeting.guard(respondents.userIds);
    const eligible = respondents.userIds.filter((id) => {
      const member = members.get(id);
      return member?.eligible && includes(respondents, id, member.revision);
    });
    if (type !== 'assign') return eligible;
    const added = eligible.filter(
      (id) => !includes(before.respondents, id, members.get(id).revision),
    );
    if (!added.length) return [];
    const answers = await ctx.all('answer', {
      questionId,
      promptVersion: question.promptVersion,
      userId: { $in: added },
    });
    const answered = new Set(answers.map(({ userId }) => userId));
    return added.filter((id) => !answered.has(id));
  }
  if (type === 'publish') return members.keys();
  if (type === 'assign') return [];
  // Answers cannot be edited in a question batch. Use the first prior wording,
  // even when a later edit has already superseded an intermediate reopening.
  const answers =
    priorAnswers ?? (await ctx.all('answer', { questionId, promptVersion: before.promptVersion }));
  return answers.map(({ userId }) => userId);
};

const attention = (ctx, batch) => {
  const events = new Map();
  const edited = new Set();
  const edit = (id) => {
    check(
      !edited.has(id) && !events.has(id),
      409,
      'Set respondents once, before publication or reopening',
    );
    edited.add(id);
  };
  const record = (type, question, before, priorAnswers) => {
    const previous = events.get(question.id);
    // Publication cannot follow reopening; assignment after either is rejected.
    if (previous && previous.type !== 'assign') return;
    // Keep insertion order aligned with the surviving event, not an earlier assignment.
    if (previous) events.delete(question.id);
    events.set(question.id, { type, question, before, priorAnswers });
  };
  let mentions;
  const mention = (userIds, data) => {
    if (userIds.length) mentions = { userIds, data };
  };
  const flush = async () => {
    if (!events.size && !mentions) return;
    const members = await ctx.targeting.load();
    const groups = new Map();
    const eligible = (id) => id !== ctx.user.id && members.get(id)?.eligible;
    const pending = [...events.values()];
    for (let i = 0; i < pending.length; i += 1) {
      const event = pending[i];
      // A later save may move an entire branch, including this question.
      const q = batch ? await ctx.get('question', event.question.id) : event.question;
      const ids = new Set(await recipients(ctx, members, event, q));
      ctx.targeting.guard(ids);
      const { type } = event;
      if (!groups.has(type)) groups.set(type, new Map());
      const group = groups.get(type);
      ids.forEach((id) => {
        if (!eligible(id)) return;
        if (!group.has(id)) group.set(id, { questionId: q.id, count: 0, topics: new Set() });
        const entry = group.get(id);
        entry.count += 1;
        entry.topics.add(q.topicId);
      });
    }
    groups.forEach((group, type) => {
      group.forEach(({ questionId, count, topics }, id) => {
        ctx.alert([id], type, { questionId, count, topicIds: [...topics] });
      });
    });
    // Mentions occur only in standalone transitions and comments.
    if (mentions) {
      const { userIds, data } = mentions;
      check(
        userIds.every((id) => members.has(id)),
        400,
        'Mention current members only',
      );
      ctx.targeting.guard(userIds);
      const remaining = userIds.filter(
        (id) => eligible(id) && !groups.get('clarify')?.has(id) && !groups.get('reopen')?.has(id),
      );
      if (remaining.length) ctx.alert(remaining, 'mention', data);
    }
  };
  return { edit, record, mention, flush };
};

module.exports = attention;
