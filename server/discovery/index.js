const { transaction, collection, sessionOptions } = require('../db/mongo');
const { getWorkspaceReadScope } = require('../utils/workspace-access');
const avatarThumbnailUrl = require('../utils/avatar-thumbnail-url');
const { readCursor } = require('../mcp/read-cursor');
const { scope, summary, validId } = require('./access');
const { rows, kinds } = require('./journal');
const { check } = require('./errors');
const paged = require('./paged');
const { execute, destroy } = require('./commands');
const { links } = require('./workspace');
const { progress, questionPage } = require('./interviews');
const knowledge = require('./knowledge');
const coverage = require('./coverage');
const { pending } = require('./pending');
const { roster, eligibilityToken } = require('./eligibility');

const order = (a, b) => a.position - b.position || a.id.localeCompare(b.id);
const pageSize = (input = 50) => {
  const size = Number(input);
  check(Number.isInteger(size) && size > 0 && size <= 100);
  return size;
};

// Resolve the one requested card before paging, not every link on every
// investigation. A moved or trashed card cannot qualify a different project.
const cardProject = async (cardId, { fullProjectIds, memberships }) => {
  const card = await Card.findOne(cardId).select(['boardId', 'listId']);
  if (!card) return null;
  const board = await Board.findOne(card.boardId).select(['projectId']);
  if (!board) return null;
  const allowed =
    fullProjectIds.includes(board.projectId) ||
    memberships.some(
      ({ boardId, projectId }) => boardId === card.boardId && projectId === board.projectId,
    );
  if (!allowed) return null;
  const list = await List.findOne(card.listId).select(['boardId', 'type']);
  return list && list.boardId === card.boardId && list.type !== List.Types.TRASH
    ? board.projectId
    : null;
};

const unreadCount = async (user, discoveryId, member) => {
  if (!member) return 0;
  // Match inbox.list's grouping and membership incarnation, not event count.
  const types = await collection('discovery_alert').distinct(
    'type',
    {
      discoveryId,
      userId: user.id,
      memberId: member._id,
      revision: { $gte: member.revision },
      isRead: false,
    },
    sessionOptions(),
  );
  return types.length;
};

const list = (user, { projectId, cardId } = {}, page = null) =>
  transaction(async () => {
    if (projectId !== undefined) check(validId(projectId));
    if (cardId !== undefined) check(validId(cardId));
    const actor = await User.qm.getOneById(user.id, { withDeactivated: false });
    check(actor, 404, 'Discovery not found');
    const workspace = await getWorkspaceReadScope(actor);
    const { fullProjectIds, discoveryProjectIds } = workspace;
    const filter = { projectId: projectId || { $in: [...fullProjectIds, ...discoveryProjectIds] } };
    if (cardId) {
      const pid = await cardProject(cardId, workspace);
      if (!pid || (projectId && projectId !== pid)) return { items: [] };
      filter.projectId = pid;
    }
    const size = page && pageSize(page.limit);
    if (page?.after !== undefined) {
      check(validId(page.after));
      filter._id = { $gt: page.after };
    }
    const lookup = (from, as, where) => ({
      $lookup: {
        from,
        as,
        localField: '_id',
        foreignField: 'discoveryId',
        pipeline: [{ $match: where }, { $project: { revision: 1 } }],
      },
    });
    const pipeline = [
      { $match: filter },
      { $sort: { _id: 1 } },
      { $project: { projectId: 1 } },
      lookup('discovery_member', 'members', { userId: user.id }),
      {
        $match: {
          $or: [{ projectId: { $in: fullProjectIds } }, { 'members.0': { $exists: true } }],
        },
      },
    ];
    if (cardId)
      pipeline.push(lookup('discovery_link', 'links', { cardId }), {
        $match: { 'links.0': { $exists: true } },
      });
    if (page) pipeline.push({ $limit: size + 1 });
    const visible = await collection('discovery').aggregate(pipeline, sessionOptions()).toArray();
    const more = page && visible.length > size;
    if (more) visible.pop();
    const items = [];
    // eslint-disable-next-line no-restricted-syntax
    for (const { _id: id, members } of visible) {
      // eslint-disable-next-line no-await-in-loop
      const item = paged.publicSummary(await scope(user, id));
      items.push({
        ...item,
        // eslint-disable-next-line no-await-in-loop
        progress: await paged.counts(id),
        // eslint-disable-next-line no-await-in-loop
        unreadCount: await unreadCount(user, id, members[0]),
      });
    }
    return more ? { items, next: items[size - 1].id } : { items };
  });

const cursorOffset = (codec, after) => {
  if (after == null) return 0;
  check(typeof after === 'string' && after.length < 2048);
  try {
    return codec.decode(after);
  } catch {
    check(false, 409, 'Invalid or stale page; restart');
    return null;
  }
};

const history = async (user, access, query) => {
  const { id: discoveryId, revision } = access.discovery;
  const { after, view, kind, entityId } = query;
  const changes = view === 'changes';
  const low = changes ? Number(query.afterRevision) : 0;
  const high = Number(query.throughRevision ?? revision);
  check(
    Number.isSafeInteger(low) &&
      Number.isSafeInteger(high) &&
      low >= 0 &&
      low <= high &&
      high <= revision,
  );
  const filter = { discoveryId, revision: { $gt: low, $lte: high } };
  if (!changes) {
    check((kind === 'discovery' || kinds.includes(kind)) && validId(entityId));
    filter.kind = kind;
    // Lists and comparisons identify a relationship by the card, including
    // relinks. Still accept an individual journal identity from a change page.
    if (kind === 'link') filter.$and = [{ $or: [{ entityId }, { cardId: entityId }] }];
    else if (kind !== 'member') filter.entityId = entityId;
  }
  const codec = readCursor([
    // Legacy member-history positions refer to membership rows, not users.
    kind === 'member' ? 'discovery-member-events-by-user' : 'discovery-events',
    user.id,
    discoveryId,
    view,
    kind,
    entityId,
    low,
    high,
  ]);
  const position = cursorOffset(codec, after);
  if (position) {
    filter.$or = [
      { revision: { $gt: position.revision } },
      { revision: position.revision, ordinal: { $gt: position.ordinal } },
    ];
  }
  const size = pageSize(query.limit);
  const permissions = changes || kind === 'link' ? await paged.cardStages(user, access, true) : [];
  // Removal records have no body. Resolve the original insert to expose the
  // same public user identity across removals and rejoins.
  const memberIdentity = [
    {
      $lookup: {
        from: 'discovery_version',
        localField: 'entityId',
        foreignField: 'entityId',
        as: 'membership',
        pipeline: [
          {
            $match: {
              discoveryId,
              kind: 'member',
              'record.userId': { $exists: true },
            },
          },
          { $project: { userId: '$record.userId' } },
          { $limit: 1 },
        ],
      },
    },
    {
      $set: {
        entityId: {
          $cond: [{ $eq: ['$kind', 'member'] }, { $first: '$membership.userId' }, '$entityId'],
        },
      },
    },
    { $unset: 'membership' },
  ];
  const items = await collection('discovery_version')
    .aggregate(
      [
        { $match: filter },
        { $sort: { revision: 1, ordinal: 1 } },
        ...permissions,
        ...(!changes && kind === 'member' ? [...memberIdentity, { $match: { entityId } }] : []),
        { $limit: size + 1 },
        ...(changes ? memberIdentity : []),
        { $project: { _id: 0 } },
      ],
      sessionOptions(),
    )
    .toArray();
  const more = items.length > size;
  if (more) items.pop();
  const groups = new Map();
  items.forEach((event) => {
    if (event.record && ['topic', 'question'].includes(event.kind)) {
      if (!groups.has(event.revision)) groups.set(event.revision, []);
      groups.get(event.revision).push(event);
    } else if (event.kind === 'member' && event.record) {
      Object.assign(event, { record: coverage.publicRecord('member', event.record) });
    }
  });
  // eslint-disable-next-line no-restricted-syntax
  for (const [head, events] of groups) {
    // eslint-disable-next-line no-await-in-loop
    await coverage.projectEvents(discoveryId, head, events, 'record');
  }
  const last = items[items.length - 1];
  return {
    items,
    throughRevision: high,
    next: more ? codec.encode({ revision: last.revision, ordinal: last.ordinal }) : null,
  };
};

const read = (user, id, query = {}) =>
  transaction(async () => {
    const access = await scope(user, id);
    if (query.view === 'history' || query.view === 'changes') return history(user, access, query);
    if (query.view === 'summary') return paged.overview(user, access, query.snapshotId);
    if (query.view === 'records') return paged.records(user, access, query);
    if (query.view === 'questions') return questionPage(access, query);
    if (query.view === 'pending') return pending(user, access, query);
    if (query.view === 'compare')
      return knowledge.compare(user, id, query.snapshotId, query.toSnapshotId, query);
    if (query.view === 'snapshot') {
      check(validId(query.snapshotId));
      const snapshot = await collection('discovery_snapshot').findOne(
        { _id: query.snapshotId, discoveryId: id },
        sessionOptions(),
      );
      check(snapshot, 404, 'Snapshot not found');
      const state = await knowledge.at(user, id, snapshot.capturedRevision);
      return { ...state, progress: progress(state.questions) };
    }
    check(!query.view);
    const item = summary(access);
    const people = await roster(id, { includeAvatar: true });
    const state = {
      item,
      members: people.map((member) => ({
        ...coverage.publicRecord('member', member),
        name: member.name,
        eligible: member.eligible,
        ...(member.eligible &&
          member.avatar?.uploadedFileId &&
          member.avatar.extension && { avatarUrl: avatarThumbnailUrl(member.avatar) }),
      })),
      eligibilityToken: await eligibilityToken(user.id, access.discovery, people),
      links: await links(user, id, item.projectId),
    };
    // eslint-disable-next-line no-restricted-syntax
    for (const kind of [
      'topic',
      'question',
      'answer',
      'comment',
      'source',
      'document',
      'snapshot',
    ]) {
      // eslint-disable-next-line no-await-in-loop
      state[`${kind}s`] = (await rows(id, kind)).sort(order);
    }
    Object.assign(state, await coverage.project(item, { ...state, members: people }));
    state.progress = progress(state.questions);
    return state;
  });

module.exports = { execute, destroy, list, read };
