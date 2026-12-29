const { z } = require('zod');

const { collection, sessionOptions } = require('../db/mongo');
const { readCursor } = require('../mcp/read-cursor');
const { eligibilityToken } = require('./eligibility');
const { check } = require('./errors');
const { id, parse } = require('./interview-input');

const querySchema = z.strictObject({
  view: z.literal('pending'),
  participantId: id.optional(),
  limit: z
    .union([z.int(), z.string().regex(/^\d+$/).transform(Number)])
    .pipe(z.int().min(1).max(100))
    .default(20),
  after: z.string().max(2048).optional(),
});

const activeAccount = [
  {
    $lookup: {
      from: 'user_account',
      localField: 'userId',
      foreignField: '_id',
      pipeline: [{ $match: { is_deactivated: false } }, { $project: { _id: 1 } }],
      as: 'account',
    },
  },
  { $match: { 'account.0': { $exists: true } } },
];

// A returning user must not inherit work addressed to a previous membership.
const selected = (field) => ({
  $in: [
    ['$userId', '$member.revision'],
    {
      $zip: {
        inputs: [
          { $ifNull: [`$${field}.userIds`, []] },
          { $ifNull: [`$${field}.membershipRevisions`, []] },
        ],
      },
    },
  ],
});

const pipeline = (discoveryId, { participantId, limit }, last) => [
  {
    $match: {
      discoveryId,
      state: { $in: ['open', 'answered', 'clarification'] },
    },
  },
  {
    $project: {
      promptVersion: 1,
      respondents: 1,
      clarification: {
        $cond: [
          {
            $and: [
              { $eq: ['$state', 'clarification'] },
              { $eq: ['$clarification.promptVersion', '$promptVersion'] },
            ],
          },
          '$clarification',
          null,
        ],
      },
    },
  },
  // Union within one question (two bounded sets), not across the whole workspace.
  {
    $set: {
      userId: {
        $setUnion: [
          { $ifNull: ['$respondents.userIds', []] },
          { $ifNull: ['$clarification.userIds', []] },
        ],
      },
    },
  },
  { $unwind: '$userId' },
  ...(participantId ? [{ $match: { userId: participantId } }] : []),
  ...(last
    ? [
        {
          $match: {
            $or: [
              { userId: { $gt: last.userId } },
              { userId: last.userId, _id: { $gt: last.questionId } },
            ],
          },
        },
      ]
    : []),
  {
    $lookup: {
      from: 'discovery_member',
      let: { person: '$userId' },
      pipeline: [
        { $match: { discoveryId, $expr: { $eq: ['$userId', '$$person'] } } },
        { $project: { revision: 1 } },
      ],
      as: 'member',
    },
  },
  { $unwind: '$member' },
  ...activeAccount,
  {
    $lookup: {
      from: 'discovery_answer',
      let: { question: '$_id', person: '$userId', version: '$promptVersion' },
      pipeline: [
        {
          $match: {
            discoveryId,
            $expr: {
              $and: [
                { $eq: ['$questionId', '$$question'] },
                { $eq: ['$userId', '$$person'] },
                { $eq: ['$promptVersion', '$$version'] },
              ],
            },
          },
        },
        { $project: { revision: 1 } },
      ],
      as: 'answer',
    },
  },
  {
    $project: {
      userId: 1,
      promptVersion: 1,
      response: {
        $and: [selected('respondents'), { $eq: [{ $size: '$answer' }, 0] }],
      },
      clarification: {
        $and: [
          selected('clarification'),
          {
            $lte: [{ $ifNull: [{ $first: '$answer.revision' }, 0] }, '$clarification.revision'],
          },
        ],
      },
    },
  },
  { $match: { $or: [{ response: true }, { clarification: true }] } },
  { $sort: { userId: 1, _id: 1 } },
  { $limit: limit + 1 },
];

const pending = async (user, { discovery }, query) => {
  const { after, ...args } = parse(querySchema, query);
  const { participantId, limit } = args;
  const { id: discoveryId, revision } = discovery;
  const token = await eligibilityToken(user.id, discovery);
  const codec = readCursor(['discovery-pending', user.id, discoveryId, revision, args, token]);
  let last = null;
  if (after !== undefined) {
    try {
      last = codec.decode(after);
    } catch {
      check(false, 409, 'Invalid or stale page; restart');
    }
  }
  if (participantId) {
    const member = await collection('discovery_member')
      .aggregate(
        [
          { $match: { discoveryId, userId: participantId } },
          ...activeAccount,
          { $project: { _id: 1 } },
        ],
        sessionOptions(),
      )
      .next();
    check(member, 400, 'Invalid participant');
  }
  const rows =
    discovery.status === 'active'
      ? await collection('discovery_question')
          .aggregate(pipeline(discoveryId, args, last), sessionOptions())
          .toArray()
      : [];
  const more = rows.length > limit;
  if (more) rows.pop();
  const items = [];
  const base = sails.config.custom.baseUrl.replace(/\/+$/, '');
  rows.forEach(({ _id: questionId, userId, promptVersion, response, clarification }) => {
    if (items.at(-1)?.userId !== userId) items.push({ userId, questions: [] });
    items.at(-1).questions.push({
      questionId,
      promptVersion,
      url: `${base}/discoveries/${discoveryId}?tab=interview&questionId=${questionId}`,
      reasons: [response && 'response', clarification && 'clarification'].filter(Boolean),
    });
  });
  const tail = rows.at(-1);
  return {
    items,
    start: after ?? codec.encode(null),
    next: more ? codec.encode({ userId: tail.userId, questionId: tail._id }) : null,
  };
};

module.exports = { pending, pendingPipeline: pipeline };
