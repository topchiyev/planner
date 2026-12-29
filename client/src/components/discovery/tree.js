import Config from '../../constants/Config';

const compare = (a, b) => a.position - b.position || a.id.localeCompare(b.id);

export const positionAt = (items, index = items.length) => {
  const before = items[index - 1]?.position || 0;
  return items[index]
    ? before + (items[index].position - before) / 2
    : before + Config.POSITION_GAP;
};

export const reorder = (items, index, offset) => {
  const remaining = items.filter((_, i) => i !== index);
  const position = positionAt(remaining, index + offset);
  const item = items[index];
  if (item.topicId) {
    const { id: questionId, topicId, parentId } = item;
    return ['moveQuestion', { questionId, topicId, parentId, position }];
  }
  const { id, title, introduction } = item;
  return ['saveTopic', { id, title, introduction, position }];
};

export const isLive = ({ state }) => !['draft', 'obsolete'].includes(state);

export const buildTree = (topics, questions) => {
  const roots = new Map(topics.map(({ id }) => [id, []]));
  const children = new Map(questions.map(({ id }) => [id, []]));
  const byId = new Map(questions.map((q) => [q.id, q]));
  [...questions].sort(compare).forEach((q) => {
    const siblings = q.parentId ? children.get(q.parentId) : roots.get(q.topicId);
    siblings?.push(q);
  });

  // Preorder with exclusive subtree ends: no recursion or copied ancestor paths.
  const sections = [...topics].sort(compare).map((topic) => {
    const rows = [];
    const stack = [];
    const push = (siblings, depth) => {
      for (let i = siblings.length - 1; i >= 0; i -= 1) {
        stack.push({ q: siblings[i], depth, siblings, index: i });
      }
    };
    push(roots.get(topic.id), 0);
    while (stack.length) {
      const row = stack.pop();
      if (row.start !== undefined) {
        row.end = rows.length;
      } else {
        row.start = rows.length;
        rows.push(row);
        stack.push(row);
        push(children.get(row.q.id), row.depth + 1);
      }
    }
    const live = rows.filter(({ q }) => isLive(q));
    return {
      topic,
      rows,
      total: live.length,
      resolved: live.filter(({ q }) => q.state === 'resolved').length,
    };
  });
  return { sections, roots, children, byId };
};

export const liveQueue = ({ sections }) =>
  sections.flatMap(({ rows }) => rows.map(({ q }) => q).filter(isLive));

// Membership-bound slots, not the public list of names, determine personal work.
export const answerScopes = (queue, answers, userId, active = true) => {
  const versions = new Map(queue.map((q) => [q.id, q.promptVersion]));
  const answered = new Set();
  answers.forEach((answer) => {
    if (answer.userId === userId && versions.get(answer.questionId) === answer.promptVersion) {
      answered.add(answer.questionId);
    }
  });
  const mine = new Set();
  const everyone = new Set();
  const pending = new Set();
  const invitations = new Set();
  const unfinished = new Set();
  const available = (slot) => slot.available && slot.userId === userId;
  queue.forEach((q) => {
    const expected = q.coverage?.expected?.find(available);
    const clarification = q.coverage?.clarification?.find(available);
    if (expected || clarification) mine.add(q.id);
    const audience = q.effectiveRespondents || q.respondents;
    if (audience ? audience.mode === 'everyone' : !q.coverage?.expected?.length) everyone.add(q.id);
    if (!active || q.state === 'resolved') return;
    if (expected?.pending || clarification?.pending) pending.add(q.id);
    if (everyone.has(q.id) && !answered.has(q.id)) invitations.add(q.id);
    if (pending.has(q.id) || invitations.has(q.id)) unfinished.add(q.id);
  });
  return { mine, everyone, pending, invitations, unfinished };
};

export const unansweredIds = (queue, answers, userId) =>
  answerScopes(queue, answers, userId).unfinished;

// Keep the full preorder as an anchor even when the editor falls outside the filter.
export const questionSteps = (queue, selected, unanswered, matches) => {
  const steps = matches ? queue.filter((q) => matches.has(q.id) || q.id === selected?.id) : queue;
  const index = steps.findIndex((q) => q.id === selected?.id);
  let skip = null;
  if (index >= 0) {
    for (let offset = 1; offset < steps.length; offset += 1) {
      const { id } = steps[(index + offset) % steps.length];
      if (unanswered.has(id)) {
        skip = id;
        break;
      }
    }
  }
  return {
    previous: steps[index - 1]?.id ?? null,
    next: index >= 0 ? (steps[index + 1]?.id ?? null) : null,
    skip,
  };
};

export const visibleRows = (rows, expanded, filter) => {
  if (filter) {
    return rows.filter(({ q }) =>
      filter === 'review' ? isLive(q) && q.needsReview : q.state === filter,
    );
  }
  const visible = [];
  let i = 0;
  while (i < rows.length) {
    const row = rows[i];
    visible.push(row);
    i = row.q.state === 'obsolete' && !expanded.includes(row.q.id) ? row.end : i + 1;
  }
  return visible;
};

export const destinations = (rows, question) => {
  const start = rows.findIndex(({ q }) => q.id === question.id);
  return rows.filter(
    ({ q }, i) =>
      (start === -1 || i < start || i >= rows[start].end) &&
      (isLive(q) || (question.state === 'draft' && q.state === 'draft')),
  );
};

export const replacements = (sections, question, branch) =>
  sections.flatMap(({ rows }) => {
    const candidates = branch ? destinations(rows, question) : rows;
    return candidates.map(({ q }) => q).filter((q) => q.id !== question.id && isLive(q));
  });

export const currentAnswers = (answers, question) =>
  answers.filter(
    (answer) =>
      answer.questionId === question.id && answer.promptVersion === question.promptVersion,
  );

export const publication = (sections, ids) => {
  const selected = new Set(ids);
  const questionIds = [];
  const drafts = new Set();
  let missing = false;
  sections.forEach(({ rows }) =>
    rows.forEach(({ q }) => {
      if (q.state === 'draft') {
        drafts.add(q.id);
        if (selected.has(q.id)) {
          questionIds.push(q.id);
          if (drafts.has(q.parentId) && !selected.has(q.parentId)) missing = true;
        }
      }
    }),
  );
  return { questionIds, missing };
};

export const questionData = (form, question) => {
  const type = form.get('type');
  const options = ['single', 'multiple'].includes(type)
    ? form
        .get('options')
        .split('\n')
        .map((value) => value.trim())
        .filter(Boolean)
    : [];
  if (
    ['single', 'multiple'].includes(type) &&
    (options.length < 2 || new Set(options).size !== options.length)
  )
    return null;
  const { id, topicId, parentId, position } = question;
  const data = { topicId, parentId, position, prompt: form.get('prompt').trim(), type, options };
  if (id) data.id = id;
  if (id && isLive(question)) data.reopen = true;
  return data;
};

export const decision = (form, questionId, answers) => {
  const state = form.get('state');
  const reason = form.get('reason').trim();
  const data = { questionId, state, reason };
  if (state === 'resolved') {
    const ids = form.getAll('evidence');
    const evidence = answers
      .filter(({ id }) => ids.includes(id))
      .map(({ id: answerId, revision }) => ({ answerId, revision }));
    if (!evidence.length) return null;
    data.conclusion = { text: form.get('conclusion').trim(), evidence, reason };
  }
  if (state === 'obsolete') {
    data.branch = form.has('branch');
    if (form.get('replacementId')) data.replacementId = form.get('replacementId');
  }
  if (state === 'clarification') data.mentionUserIds = form.getAll('mention');
  return data;
};
