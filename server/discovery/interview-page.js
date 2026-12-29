const { z } = require('zod');

const mongo = require('../db/mongo');
const { check } = require('./errors');
const { project } = require('./coverage');
const { id, parse } = require('./interview-input');

const liveStates = ['open', 'answered', 'clarification', 'resolved'];
const live = (question) => liveStates.includes(question.state);
const querySchema = z.strictObject({
  view: z.literal('questions').optional(),
  topicId: id.optional(),
  parentId: id.nullable().optional(),
  filter: z
    .enum([
      'all',
      'interview',
      'outstanding',
      'unanswered',
      'review',
      'draft',
      'obsolete',
      ...liveStates,
    ])
    .default('all'),
  after: id.optional(),
  limit: z
    .union([
      z
        .string()
        .regex(/^\d{1,3}$/)
        .transform(Number),
      z.number(),
    ])
    .pipe(z.int().min(1).max(100))
    .default(50),
});

const progress = (questions) => {
  const counts = { total: 0, resolved: 0, open: 0, answered: 0, clarification: 0, review: 0 };
  questions.forEach((question) => {
    if (live(question)) {
      counts.total += 1;
      counts[question.state] += 1;
      if (question.needsReview) counts.review += 1;
    }
  });
  return counts;
};

const filters = {
  all: {},
  interview: { state: { $in: liveStates } },
  unanswered: { state: 'open' },
  review: { state: 'resolved', needsReview: true },
  outstanding: {
    $or: [
      { state: { $in: ['open', 'answered', 'clarification'] } },
      { state: 'resolved', needsReview: true },
    ],
  },
};

// Called by the shared read service *after* scope(), inside its read transaction.
const questionPage = async ({ discovery }, query) => {
  const { topicId, parentId, filter, after, limit } = parse(querySchema, query);
  const where = { discoveryId: discovery.id, ...(filters[filter] ?? { state: filter }) };
  if (topicId) where.topicId = topicId;
  if (parentId !== undefined) where.parentId = parentId;
  const questions = mongo.collection('discovery_question');
  const options = mongo.sessionOptions();
  if (after) {
    const cursor = await questions.findOne({ ...where, _id: after }, options);
    check(cursor, 409, 'Invalid question cursor; refresh');
    where.$and = [
      {
        $or: [
          { position: { $gt: cursor.position } },
          { position: cursor.position, _id: { $gt: after } },
        ],
      },
    ];
  }
  const rows = await questions
    .find(where, options)
    .sort({ position: 1, _id: 1 })
    .limit(limit + 1)
    .toArray();
  const { questions: items } = await project(discovery, {
    questions: rows.slice(0, limit).map(({ _id, ...record }) => ({ ...record, id: _id })),
  });
  return rows.length > limit ? { items, next: items[limit - 1].id } : { items };
};

const pageInput = querySchema.pick({ after: true, limit: true });

module.exports = { questionPage, progress, live, pageInput };
