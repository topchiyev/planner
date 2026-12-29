import {
  answerScopes,
  buildTree,
  currentAnswers,
  decision,
  destinations,
  liveQueue,
  publication,
  questionSteps,
  unansweredIds,
  questionData,
  reorder,
  replacements,
  visibleRows,
} from './tree';

jest.mock('../../constants/Config', () => ({ POSITION_GAP: 65536 }));

const topic = { id: 't', title: 'Pricing', introduction: 'Context', position: 100 };
const question = (id, parentId = null, state = 'open') => ({
  id,
  parentId,
  state,
  topicId: topic.id,
  prompt: id,
  position: 100,
});

const ids = (rows) => rows.map(({ q }) => q.id);

test('ordered preorder is iterative even for deeply nested follow-ups', () => {
  const questions = Array.from({ length: 12000 }, (_, i) =>
    question(String(i), i ? String(i - 1) : null),
  );
  const {
    sections: [{ rows }],
  } = buildTree([topic], questions.reverse());
  expect(liveQueue({ sections: [{ rows }] })[11999].id).toBe('11999');
  expect(rows[0].end).toBe(12000);
  expect(rows[11999].depth).toBe(11999);
  expect(destinations(rows, questions[11999])).toHaveLength(0);
});

test('collapsed retirement keeps live children in progress and review and leaves siblings intact', () => {
  const old = question('a', null, 'obsolete');
  const review = { ...question('child', 'a', 'resolved'), needsReview: true };
  const sibling = {
    ...question('b', null, 'resolved'),
    conclusion: { text: 'Keep', evidence: [] },
  };
  const {
    sections: [section],
  } = buildTree([topic], [sibling, review, old, question('draft', null, 'draft')]);
  expect(section).toMatchObject({ total: 2, resolved: 2 });
  const visible = visibleRows(section.rows, [], '');
  expect(ids(visible)).toEqual(['a', 'b', 'draft']);
  expect(visible[1].q.conclusion.text).toBe('Keep');
  expect(ids(visibleRows(section.rows, ['a'], ''))).toEqual(['a', 'child', 'b', 'draft']);
  expect(ids(visibleRows(section.rows, [], 'review'))).toEqual(['child']);
});

test('live preorder uses topic order, stable sibling ties and retired ancestry beyond 100', () => {
  const followUps = Array.from({ length: 112 }, (_, i) => ({
    ...question(String(i), 'old', i === 111 ? 'resolved' : 'open'),
    position: i,
  }));
  const tree = buildTree(
    [topic, { id: 'first', position: 1 }],
    [
      ...followUps.reverse(),
      question('old', null, 'obsolete'),
      question('draft', null, 'draft'),
      question('b'),
      question('a'),
      { ...question('z'), topicId: 'first' },
    ],
  );
  const queue = liveQueue(tree);
  expect(queue.slice(0, 4).map(({ id }) => id)).toEqual(['z', 'a', 'b', '0']);
  expect(queue[114].id).toBe('111');
  const section = tree.sections[1];
  expect(ids(visibleRows(section.rows, [], 'resolved'))).toEqual(['111']);
  expect(section).toMatchObject({ resolved: 1, total: 114 });
});

test('personal work ignores other contributors, earlier wording and resolved questions', () => {
  const queue = ['a', 'b', 'c', 'd'].map((id) => ({
    ...question(id, null, id === 'c' ? 'resolved' : 'answered'),
    promptVersion: 2,
  }));
  const unanswered = unansweredIds(
    queue,
    [
      { questionId: 'a', userId: 'me', promptVersion: 1 },
      { questionId: 'a', userId: 'other', promptVersion: 2 },
      { questionId: 'b', userId: 'me', promptVersion: 2 },
    ],
    'me',
  );
  expect([...unanswered]).toEqual(['a', 'd']);
  expect(questionSteps(queue, queue[0], unanswered)).toEqual({
    previous: null,
    next: 'b',
    skip: 'd',
  });
  expect(questionSteps(queue, queue[3], unanswered)).toEqual({
    previous: 'c',
    next: null,
    skip: 'a',
  });
  expect(questionSteps(queue, queue[0], new Set(['a'])).skip).toBeNull();
  expect(questionSteps(queue, null, unanswered)).toEqual({
    previous: null,
    next: null,
    skip: null,
  });
});

test('directed and Everyone scopes overlap but outstanding work is counted once per question', () => {
  const me = { userId: 'me', available: true, pending: true, answered: false };
  const answered = { ...me, pending: false, answered: true };
  const request = (id, expected, clarification = []) => ({
    ...question(id),
    effectiveRespondents: { mode: expected.length ? 'selected' : 'everyone' },
    coverage: { expected, clarification },
  });
  const queue = [
    question('legacy'),
    request('theirs', [{ ...me, userId: 'other' }]),
    request('rejoined', [{ ...answered, available: false }]),
    request('both', [me], [me]),
    request('done', [answered]),
    request('clarify', [], [me]),
    request('revision', [answered], [me]),
    request('completedRound', [], [answered]),
  ];
  const answers = ['clarify', 'completedRound'].map((questionId) => ({
    questionId,
    userId: 'me',
  }));
  const { mine, everyone, unfinished, pending, invitations } = answerScopes(queue, answers, 'me');
  expect([...mine]).toEqual(['both', 'done', 'clarify', 'revision', 'completedRound']);
  expect([...everyone]).toEqual(['legacy', 'clarify', 'completedRound']);
  expect([...pending]).toEqual(['both', 'clarify', 'revision']);
  expect([...invitations]).toEqual(['legacy']);
  expect([...unfinished]).toEqual(['legacy', 'both', 'clarify', 'revision']);
  expect(questionSteps(queue, queue[0], unfinished).skip).toBe('both');
  expect(questionSteps(queue, queue[3], unfinished, mine)).toEqual({
    previous: null,
    next: 'done',
    skip: 'clarify',
  });
  expect(questionSteps(queue, queue[4], unfinished, everyone)).toEqual({
    previous: 'legacy',
    next: 'clarify',
    skip: 'clarify',
  });
  expect(questionSteps(queue, queue[7], unfinished, mine).skip).toBe('both');
  expect(questionSteps(queue, queue[3], unfinished, new Set())).toEqual({
    previous: null,
    next: null,
    skip: null,
  });
  expect(answerScopes(queue, answers, 'me', false).unfinished.size).toBe(0);
});

test('move targets exclude self, descendants and draft parents for live questions', () => {
  const root = question('a');
  const draft = question('d', null, 'draft');
  const {
    sections: [{ rows }],
  } = buildTree([topic], [root, question('b', 'a'), question('c', 'b'), draft, question('e')]);
  expect(ids(destinations(rows, root))).toEqual(['e']);
  expect(ids(destinations(rows, question('elsewhere')))).toEqual(['a', 'b', 'c', 'e']);
  expect(ids(destinations(rows, question('other', null, 'draft')))).toContain('d');
});

test('a descendant cannot replace an entire retiring branch', () => {
  const parent = question('a');
  const child = question('b', 'a');
  const other = question('c');
  const { sections } = buildTree([topic], [parent, child, other]);
  expect(replacements(sections, parent, true)).toEqual([other]);
  expect(replacements(sections, parent, false)).toEqual([child, other]);
});

test('only current wording for this question is offered for resolution', () => {
  const current = { questionId: 'a', promptVersion: 2 };
  expect(
    currentAnswers([current, { ...current, questionId: 'b' }, { ...current, promptVersion: 1 }], {
      id: 'a',
      promptVersion: 2,
    }),
  ).toEqual([current]);
});

test('arrows only change the position within siblings; topics retain introductions', () => {
  const items = [
    question('a', 'p'),
    { ...question('b', 'p'), position: 200 },
    { ...question('c', 'p'), position: 300 },
  ];
  expect(reorder(items, 0, 1)).toEqual([
    'moveQuestion',
    { questionId: 'a', topicId: 't', parentId: 'p', position: 250 },
  ]);
  expect(reorder(items, 1, -1)[1].position).toBe(50);
  expect(reorder([topic, { ...topic, id: 'other', position: 200 }], 0, 1)).toEqual([
    'saveTopic',
    { ...topic, position: 65736 },
  ]);
});

test('publication only sends drafts, parents first, and detects missing ancestors', () => {
  const { sections } = buildTree(
    [topic],
    [
      question('a', null, 'draft'),
      question('b', 'a', 'draft'),
      question('c', 'b', 'draft'),
      question('live'),
    ],
  );
  expect(publication(sections, ['b', 'c']).missing).toBe(true);
  expect(publication(sections, ['c', 'live', 'b', 'a'])).toEqual({
    missing: false,
    questionIds: ['a', 'b', 'c'],
  });
});

test('only published edits explicitly reopen, with choice options normalized', () => {
  const form = new URLSearchParams({ prompt: ' Why? ', type: 'multiple', options: ' A \nB\n' });
  expect(questionData(form, question('a'))).toEqual({
    id: 'a',
    topicId: 't',
    parentId: null,
    position: 100,
    prompt: 'Why?',
    type: 'multiple',
    options: ['A', 'B'],
    reopen: true,
  });
  form.set('options', 'A\nA');
  expect(questionData(form, question('a'))).toBeNull();
  form.set('type', 'yesNo');
  const data = questionData(form, question('a', null, 'draft'));
  expect(data.options).toEqual([]);
  expect(data).not.toHaveProperty('reopen');
});

test('resolution requires a cited answer and pins only selected revisions', () => {
  const form = new URLSearchParams({ state: 'resolved', reason: 'Confirmed', conclusion: 'Keep' });
  const answers = [
    { id: 'first', revision: 4 },
    { id: 'second', revision: 7 },
  ];
  expect(decision(form, 'q', answers)).toBeNull();
  form.append('evidence', 'second');
  expect(decision(form, 'q', answers)).toEqual({
    questionId: 'q',
    state: 'resolved',
    reason: 'Confirmed',
    conclusion: {
      text: 'Keep',
      reason: 'Confirmed',
      evidence: [{ answerId: 'second', revision: 7 }],
    },
  });
});

test('single retirement is the default, with explicit branch and replacement fields', () => {
  const form = new URLSearchParams({ state: 'obsolete', reason: 'Changed' });
  expect(decision(form, 'q', [])).toEqual({
    questionId: 'q',
    state: 'obsolete',
    reason: 'Changed',
    branch: false,
  });
  form.set('branch', 'on');
  form.set('replacementId', 'other');
  expect(decision(form, 'q', [])).toMatchObject({ branch: true, replacementId: 'other' });
  form.set('state', 'clarification');
  form.append('mention', 'member');
  expect(decision(form, 'q', [])).toEqual({
    questionId: 'q',
    state: 'clarification',
    reason: 'Changed',
    mentionUserIds: ['member'],
  });
});
