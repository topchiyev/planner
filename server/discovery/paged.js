const { z } = require('zod');

const { collection, sessionOptions } = require('../db/mongo');
const { readCursor } = require('../mcp/read-cursor');
const { getProjectReadScope } = require('../utils/workspace-access');
const { present, summary, validId } = require('./access');
const { check } = require('./errors');
const { id, parse } = require('./interview-input');
const { progress } = require('./interview-page');
const { eligibilityToken } = require('./eligibility');
const { project: projectCoverage, accountStages, capturedDiscovery } = require('./coverage');

const { content } = require('./head');

const publicSummary = (access) => summary({ ...access, discovery: content(access.discovery) });

const fields = {
  member: ['userId', 'roleDescription'],
  link: ['cardId'],
  topic: ['title', 'introduction', 'position', 'defaultRespondents'],
  question: [
    'topicId',
    'parentId',
    'position',
    'prompt',
    'type',
    'options',
    'state',
    'promptVersion',
    'needsReview',
    'conclusion',
    'reason',
    'replacementId',
    'respondents',
    'respondentSource',
    'clarification',
  ],
  answer: [
    'questionId',
    'promptVersion',
    'userId',
    'text',
    'choices',
    'alternative',
    'explanation',
    'fileIds',
    'prompt',
    'options',
  ],
  comment: ['answerId', 'userId', 'text', 'mentionUserIds'],
  source: ['name', 'mimeType', 'size', 'previewSize', 'userId', 'questionId'],
  document: ['type', 'text', 'userId'],
  snapshot: ['title', 'reason', 'summary', 'capturedRevision', 'userId'],
};
const sections = Object.keys(fields).map((kind) => `${kind}s`);
const states = ['open', 'answered', 'clarification', 'resolved'];
const filters = [...states, 'draft', 'obsolete', 'review', 'outstanding', 'unanswered'];
const querySchema = z.strictObject({
  view: z.literal('records'),
  includeStart: z.boolean().optional(),
  section: z.enum(sections),
  snapshotId: id.optional(),
  topicId: id.optional(),
  parentId: id.nullable().optional(),
  questionId: id.optional(),
  answerId: id.optional(),
  filter: z.enum(filters).optional(),
  limit: z.int().min(1).max(100).default(50),
  after: z.string().max(2048).optional(),
});

const captured = async (discoveryId, snapshotId) => {
  if (snapshotId === undefined) return null;
  check(validId(snapshotId));
  const snapshot = await collection('discovery_snapshot').findOne(
    { _id: snapshotId, discoveryId },
    { ...sessionOptions(), projection: { capturedRevision: 1 } },
  );
  check(snapshot, 404, 'Snapshot not found');
  return snapshot.capturedRevision;
};

// Group only the small selection keys. Resolve the winning version before
// filtering by mutable attributes (or dropping a tombstone), never afterwards.
const latest = (discoveryId, kind, revision, selected) => [
  { $match: { discoveryId, kind, revision: { $lte: revision } } },
  { $sort: { revision: -1, ordinal: -1 } },
  {
    $group: {
      _id: '$entityId',
      versionId: { $first: '$_id' },
      ...Object.fromEntries(selected.map((key) => [key, { $first: `$record.${key}` }])),
    },
  },
  { $match: { id: { $ne: null } } },
];

const aggregate = (name, pipeline) =>
  collection(name)
    .aggregate(pipeline, { ...sessionOptions(), allowDiskUse: true })
    .toArray();

const counts = async (discoveryId, revision = null) => {
  const live = revision === null;
  const groups = await aggregate(live ? 'discovery_question' : 'discovery_version', [
    ...(live ? [] : latest(discoveryId, 'question', revision, ['id', 'state', 'needsReview'])),
    { $match: { ...(live && { discoveryId }), state: { $in: states } } },
    {
      $group: {
        _id: '$state',
        count: { $sum: 1 },
        review: { $sum: { $cond: ['$needsReview', 1, 0] } },
      },
    },
  ]);
  const result = progress([]);
  groups.forEach(({ _id, count, review }) => {
    result[_id] = count;
    result.total += count;
    result.review += review;
  });
  return result;
};

const overview = async (user, access, snapshotId) => {
  const { id: discoveryId } = access.discovery;
  const revision = await captured(discoveryId, snapshotId);
  const discovery =
    revision === null ? access.discovery : await capturedDiscovery(discoveryId, revision);
  return {
    item: publicSummary({ ...access, discovery }),
    progress: await counts(discoveryId, revision),
    ...(revision === null && {
      eligibilityToken: await eligibilityToken(user.id, discovery),
    }),
  };
};

const selection = (kind, { questionId, answerId, topicId, parentId, filter }) => {
  if (kind === 'answer' && questionId) return { questionId };
  if (kind === 'comment' && answerId) return { answerId };
  if (kind !== 'question') return {};
  const where = {};
  if (topicId) where.topicId = topicId;
  if (parentId !== undefined) where.parentId = parentId;
  const review = { state: 'resolved', needsReview: true };
  if (filter === 'outstanding') {
    where.$or = [{ state: { $in: ['open', 'answered', 'clarification'] } }, review];
  } else if (filter === 'review') Object.assign(where, review);
  else if (filter) where.state = filter === 'unanswered' ? 'open' : filter;
  return where;
};

const join = (from, localField, as, projection) => [
  {
    $lookup: {
      from,
      localField,
      foreignField: '_id',
      as,
      pipeline: [{ $project: projection }],
    },
  },
  { $unwind: `$${as}` },
];

// Check the card's current placement and permissions, not whether the link
// still exists. Unlink events have the same cardId as the original link.
const cardStages = async (user, { project }, events = false) => {
  const actor = await User.qm.getOneById(user.id, { withDeactivated: false });
  check(actor, 404, 'Discovery not found');
  const { full, memberships } = await getProjectReadScope(actor, project);
  const lookup = {
    $lookup: {
      from: 'card',
      localField: 'cardId',
      foreignField: '_id',
      as: 'visibleCard',
      pipeline: [
        { $project: { board_id: 1, list_id: 1, name: 1, ticket_code: 1 } },
        ...join('board', 'board_id', 'board', { project_id: 1 }),
        {
          $match: {
            'board.project_id': project.id,
            ...(!full && { 'board._id': { $in: memberships.map(({ boardId }) => boardId) } }),
          },
        },
        ...join('list', 'list_id', 'list', { board_id: 1, type: 1 }),
        {
          $match: {
            'list.type': { $ne: List.Types.TRASH },
            $expr: { $eq: ['$list.board_id', '$board._id'] },
          },
        },
      ],
    },
  };
  if (events) {
    return [
      lookup,
      { $match: { $or: [{ kind: { $ne: 'link' } }, { 'visibleCard.0': { $exists: true } }] } },
      { $unset: 'visibleCard' },
    ];
  }
  return [
    lookup,
    { $unwind: '$visibleCard' },
    {
      $project: {
        id: '$cardId',
        name: '$visibleCard.name',
        ticketCode: '$visibleCard.ticket_code',
      },
    },
  ];
};

const keys = {
  question: ['topicId', 'parentId', 'position', 'state', 'needsReview'],
  topic: ['position'],
  answer: ['questionId'],
  comment: ['answerId'],
  member: fields.member,
  link: ['cardId'],
};

const records = async (user, access, query) => {
  const { after, includeStart, ...args } = parse(querySchema, query);
  const { section, snapshotId, limit } = args;
  const kind = section.slice(0, -1);
  const { id: discoveryId } = access.discovery;
  const revision = await captured(discoveryId, snapshotId);
  const historical = revision !== null;
  const liveAudience = !historical && ['member', 'topic', 'question'].includes(kind);
  const codec = readCursor([
    // Legacy member positions used membership IDs, even on snapshots.
    kind === 'member' ? 'discovery-records-member-user-v2' : 'discovery-records',
    user.id,
    discoveryId,
    revision ?? access.discovery.revision,
    args,
    ...(liveAudience ? [await eligibilityToken(user.id, access.discovery)] : []),
  ]);
  const ordered = kind === 'topic' || kind === 'question';
  // Use the indexed public identity for member ordering and cursor positions.
  const key = kind === 'member' ? 'userId' : '_id';
  const where = selection(kind, args);
  let last;
  if (after !== undefined) {
    try {
      last = codec.decode(after);
    } catch {
      check(false, 409, 'Invalid or stale page; restart');
    }
  }
  if (last) {
    const tail = { [key]: { $gt: last.id } };
    if (ordered) {
      where.$and = [
        {
          $or: [{ position: { $gt: last.position } }, { position: last.position, ...tail }],
        },
      ];
    } else Object.assign(where, tail);
  }
  const pipeline = historical
    ? latest(discoveryId, kind, revision, ['id', ...(keys[kind] || [])])
    : [{ $match: { discoveryId } }];
  pipeline.push({ $match: where }, { $sort: ordered ? { position: 1, _id: 1 } : { [key]: 1 } });
  if (kind === 'link') pipeline.push(...(await cardStages(user, access)));
  pipeline.push({ $limit: limit + 1 });
  if (kind === 'member') pipeline.push(...accountStages(historical));
  const reference = kind === 'member' || kind === 'link';
  if (historical && !reference) {
    pipeline.push(...join('discovery_version', 'versionId', 'version', { record: 1 }), {
      $replaceWith: '$version.record',
    });
  }
  if (!reference) {
    const shared = ['discoveryId', 'revision', 'createdAt', 'updatedAt', ...fields[kind]];
    if (historical) shared.push('id');
    pipeline.push({ $project: Object.fromEntries(shared.map((field) => [field, 1])) });
  }
  const rows = await aggregate(historical ? 'discovery_version' : `discovery_${kind}`, pipeline);
  const more = rows.length > limit;
  if (more) rows.pop();
  const tail = rows.at(-1);
  const next = more ? codec.encode({ id: tail._id ?? tail.id, position: tail.position }) : null;
  const page = { next, ...(includeStart && { start: after ?? codec.encode(null) }) };
  const items = rows.map((row) => {
    if (reference) {
      const { _id, ...item } = row;
      return item;
    }
    return historical ? row : present(row);
  });
  if (items.length && (kind === 'question' || kind === 'topic')) {
    const discovery = historical
      ? await capturedDiscovery(discoveryId, revision)
      : access.discovery;
    const result = await projectCoverage(discovery, { [section]: items }, historical);
    return { items: result[section], ...page };
  }
  return { items, ...page };
};

module.exports = { cardStages, publicSummary, counts, overview, records, sections, filters };
