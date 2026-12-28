import { buildTree } from './tree';
import { citedAnswer, pinnedDecision, reviewQueues, stalePins } from './review';

jest.mock('../../constants/Config', () => ({ POSITION_GAP: 65536 }));

test('review counts flags once, not disagreement, and retains live children and individual filters', () => {
  const rows = [
    'obsolete',
    'answered',
    'clarification',
    'resolved',
    'resolved',
    'draft',
    'open',
  ].map((state, index) => ({
    topicId: 'topic',
    id: String(index),
    position: index,
    state,
    needsReview: [0, 2, 3, 5].includes(index),
    parentId: index === 1 ? '0' : null,
  }));
  const queues = reviewQueues(buildTree([{ id: 'topic' }], rows).sections);
  expect(queues.all).toEqual(rows);
  expect(queues.review).toEqual([rows[2], rows[3]]);
  expect(queues.outstanding).toEqual([rows[1], rows[2], rows[3], rows[6]]);
  rows.forEach((q) => expect(queues[q.state]).toContain(q));
  expect(reviewQueues([]).outstanding).toEqual([]);
});

const pins = [
  { answerId: 'a', revision: 2 },
  { answerId: 'b', revision: 3 },
];
const responses = pins.map(({ answerId: id, revision }) => ({ id, revision }));
const form = (data = {}) => ({
  get: (name) => ({ state: 'resolved', reason: ' Why ', conclusion: ' Decision ', ...data })[name],
  getAll: () => ['a', 'b'],
});
test('a concurrent revision or missing selection blocks the whole decision, even with other valid evidence', () => {
  const revised = [responses[0], { id: 'b', revision: 4 }];
  expect(stalePins(pins, revised)).toEqual([pins[1]]);
  expect(pinnedDecision(form(), 'q', revised, pins)).toBeNull();
  expect(pinnedDecision(form(), 'q', responses.slice(1), pins)).toBeNull();
  expect(pinnedDecision(form(), 'q', responses, [])).toBeNull();
  expect(pinnedDecision(form({ reason: ' ' }), 'q', responses, pins)).toBeNull();
  expect(pinnedDecision(form({ conclusion: ' ' }), 'q', responses, pins)).toBeNull();
  const reselected = [pins[0], { answerId: 'b', revision: 4 }];
  expect(pinnedDecision(form(), 'q', revised, reselected)).toEqual({
    questionId: 'q',
    state: 'resolved',
    reason: 'Why',
    conclusion: { text: 'Decision', reason: 'Why', evidence: reselected },
  });
});

test('citation refuses mismatched records and stops reading on invalidation', async () => {
  const request = jest
    .fn()
    .mockResolvedValueOnce({ items: [{ revision: 2, record: responses[1] }] });
  expect(await citedAnswer(request, 'd', pins[0], () => false)).toBeNull();
  request.mockResolvedValueOnce({ items: [], next: 'cursor' });
  expect(await citedAnswer(request, 'd', pins[0], () => true)).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});
