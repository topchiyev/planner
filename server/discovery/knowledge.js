const { isDeepStrictEqual } = require('node:util');
const { collection, sessionOptions } = require('../db/mongo');
const { readCursor } = require('../mcp/read-cursor');
const { scope, summary: describeDiscovery } = require('./access');
const { check, DiscoveryError } = require('./errors');
const workspace = require('./workspace');
const coverage = require('./coverage');
const { renderPdf, maxBytes } = require('./findings-pdf');

const label = (value, limit) => {
  check(typeof value === 'string' && value.trim() && value.length <= limit);
  return value.trim();
};

const commands = {
  async saveDocument(ctx, { type, text }) {
    check(['notes', 'findings'].includes(type) && typeof text === 'string');
    check(Buffer.byteLength(text) <= maxBytes, 413, 'Document too large');
    const [existing] = await ctx.all('document', { type });
    return ctx.put('document', {
      ...existing,
      type,
      text,
      userId: ctx.user.id,
    });
  },
  async snapshot(ctx, { title, reason, summary }) {
    return ctx.put('snapshot', {
      title: label(title, 250),
      reason: label(reason, 4000),
      summary: label(summary, 10000),
      capturedRevision: ctx.discovery.revision,
      userId: ctx.user.id,
    });
  },
};

const kinds = [
  'member',
  'link',
  'topic',
  'question',
  'answer',
  'comment',
  'source',
  'document',
  'snapshot',
];

// Select the final ordinal before discarding tombstones, never resurrecting a removed record.
const versions = (discoveryId, revision, include = kinds) =>
  collection('discovery_version').aggregate(
    [
      {
        $match: {
          discoveryId,
          revision: { $lte: revision },
          kind: { $in: ['discovery', ...include] },
        },
      },
      { $sort: { revision: -1, ordinal: -1 } },
      {
        $group: {
          _id: { kind: '$kind', id: '$entityId' },
          event: { $first: '$_id' },
          present: { $first: '$record.id' },
          position: { $first: '$record.position' },
        },
      },
      { $match: { present: { $ne: null } } },
      { $sort: { position: 1, '_id.id': 1 } },
      {
        $lookup: {
          from: 'discovery_version',
          localField: 'event',
          foreignField: '_id',
          as: 'version',
          pipeline: [{ $project: { record: 1 } }],
        },
      },
      { $unwind: '$version' },
      { $project: { record: '$version.record' } },
    ],
    { ...sessionOptions(), allowDiskUse: true },
  );

const captured = async (discoveryId, snapshotId) => {
  check(typeof snapshotId === 'string' && snapshotId.length > 0);
  const snapshot = await collection('discovery_snapshot').findOne(
    { _id: snapshotId, discoveryId },
    sessionOptions(),
  );
  check(snapshot, 404, 'Snapshot not found');
  return snapshot.capturedRevision;
};

const projectName = async (projectId) => {
  const project = await Project.qm.getOneById(projectId);
  check(project, 404, 'Project not found');
  return project.name;
};

const projectRevision = async (discoveryId, revision) => {
  check(Number.isSafeInteger(revision) && revision >= 0);
  const result = Object.fromEntries(kinds.map((kind) => [`${kind}s`, []]));
  await versions(discoveryId, revision).forEach(({ _id, record }) => {
    if (_id.kind === 'discovery') result.item = record;
    else result[`${_id.kind}s`].push(record);
  });
  check(result.item, 404, 'Revision not found');
  result.item.revision = revision;
  Object.assign(result, await coverage.project(result.item, result, true));
  const { members } = result;
  result.members = [];
  for (let start = 0; start < members.length; start += 100) {
    const page = members.slice(start, start + 100);
    // eslint-disable-next-line no-await-in-loop
    const users = await User.qm.getByIds(page.map(({ userId }) => userId));
    const names = new Map(users.map(({ id, name }) => [id, name]));
    result.members.push(
      ...page.map((member) => ({
        ...coverage.publicRecord('member', member),
        name: names.get(member.userId) || member.userId,
      })),
    );
  }
  return result;
};

const at = async (user, discoveryId, revision) => {
  const { discovery } = await scope(user, discoveryId);
  check(Number.isSafeInteger(revision) && revision <= discovery.revision);
  const result = await projectRevision(discoveryId, revision);
  const access = await scope(user, discoveryId);
  result.item = describeDiscovery({ ...access, discovery: result.item });
  result.links = await workspace.visibleCards(
    user,
    discovery.projectId,
    result.links.map(({ cardId }) => cardId),
  );
  return result;
};

const classify = (kind, before, after) => {
  if (!before) return 'added';
  if (!after) return 'removed';
  if (kind === 'discovery') {
    const fields = ['title', 'description', 'objective', 'scope', 'status'];
    return fields.some((field) => before[field] !== after[field]) ? 'updated' : null;
  }
  if (kind === 'member') {
    if (before.revision !== after.revision) return 'replaced';
    return (before.roleDescription || '') === (after.roleDescription || '') ? null : 'updated';
  }
  if (isDeepStrictEqual(before, after)) return null;
  if (kind === 'question') {
    if (after.replacementId && before.replacementId !== after.replacementId) return 'replaced';
    if (before.state !== after.state && after.state === 'obsolete') return 'retired';
    if (before.promptVersion !== after.promptVersion) return 'revised';
    if (!isDeepStrictEqual(before.conclusion, after.conclusion)) return 'decision';
    if (before.needsReview !== after.needsReview) return 'review';
    if (before.topicId !== after.topicId || before.parentId !== after.parentId) return 'moved';
  }
  if (before.position !== after.position) return 'moved';
  return 'updated';
};

// Group only version pointers. Revision and ordinal are the first two BSON
// fields so $max selects the last event even when its record is a tombstone.
// Rejoining or relinking allocates a new row but not a new public identity.
const differences = (discoveryId, from, to) => {
  const pointer = {
    revision: '$revision',
    ordinal: '$ordinal',
    id: { $cond: ['$record.id', '$_id', null] },
  };
  return collection('discovery_version').aggregate(
    [
      {
        $match: {
          discoveryId,
          revision: { $lte: Math.max(from, to) },
          kind: { $ne: 'snapshot' },
        },
      },
      {
        $group: {
          _id: { kind: '$kind', id: '$entityId' },
          cardId: { $max: '$record.cardId' },
          userId: { $max: '$record.userId' },
          before: {
            $max: { $cond: [{ $lte: ['$revision', from] }, pointer, null] },
          },
          after: {
            $max: { $cond: [{ $lte: ['$revision', to] }, pointer, null] },
          },
        },
      },
      {
        $group: {
          _id: {
            kind: '$_id.kind',
            id: {
              $switch: {
                branches: [
                  { case: { $eq: ['$_id.kind', 'member'] }, then: '$userId' },
                  { case: { $eq: ['$_id.kind', 'link'] }, then: '$cardId' },
                ],
                default: '$_id.id',
              },
            },
          },
          before: { $max: '$before.id' },
          after: { $max: '$after.id' },
        },
      },
      { $match: { $expr: { $ne: ['$before', '$after'] } } },
      { $sort: { '_id.kind': 1, '_id.id': 1 } },
    ],
    { ...sessionOptions(), allowDiskUse: true },
  );
};

// Only records that can appear on this page need their full bodies. Counts
// beyond the page use the fields classify reads, including member text.
const comparisonFields = Object.fromEntries(
  [
    'revision',
    'roleDescription',
    'position',
    'title',
    'description',
    'objective',
    'scope',
    'status',
    'replacementId',
    'state',
    'promptVersion',
    'conclusion',
    'needsReview',
    'topicId',
    'parentId',
  ].map((field) => [`record.${field}`, 1]),
);

const keyOf = ({ kind, id }) => (kind === 'discovery' ? kind : `${kind}:${id}`);

const loadBatch = async (user, access, batch, details) => {
  const { id: discoveryId, projectId } = access.discovery;
  const cardIds = [];
  const userIds = [];
  const versionsToRead = [];
  batch.forEach(({ _id: { kind, id }, before, after }) => {
    if (kind === 'link') cardIds.push(id);
    else {
      if (kind === 'member') userIds.push(id);
      versionsToRead.push(before, after);
    }
  });
  const cards = await workspace.visibleCards(user, projectId, cardIds);
  const users = details && userIds.length ? await User.qm.getByIds(userIds) : [];
  const names = new Map(users.map(({ id, name }) => [id, name]));
  const ids = versionsToRead.filter(Boolean);
  const events = ids.length
    ? await collection('discovery_version')
        .find(
          { discoveryId, _id: { $in: ids } },
          {
            ...sessionOptions(),
            projection: details ? { record: 1 } : comparisonFields,
          },
        )
        .toArray()
    : [];
  const records = new Map(events.map(({ _id, record }) => [String(_id), record]));
  return ({ kind, id }, pointer, revision) => {
    if (!pointer) return null;
    if (kind === 'link') return cards.find((card) => card.id === id) || null;
    const record = records.get(String(pointer));
    check(record, 404, 'Revision not found');
    if (kind === 'member') return { ...record, userId: id, name: names.get(id) || id };
    return kind === 'discovery'
      ? describeDiscovery({ ...access, discovery: { ...record, revision } })
      : record;
  };
};

const compare = async (
  user,
  discoveryId,
  snapshotId,
  toSnapshotId,
  { after, limit = 50, includeStart = false } = {},
) => {
  const access = await scope(user, discoveryId);
  const { discovery } = access;
  const size = Number(limit);
  check(
    ['string', 'number'].includes(typeof limit) &&
      Number.isInteger(size) &&
      size > 0 &&
      size <= 100,
  );
  const from = await captured(discoveryId, snapshotId);
  const cursor = readCursor(['discovery-compare', user.id, discoveryId, snapshotId, toSnapshotId]);
  let to = toSnapshotId == null ? discovery.revision : await captured(discoveryId, toSnapshotId);
  let last = '';
  if (after != null) {
    check(typeof after === 'string' && after.length <= 1024);
    try {
      [to, last] = cursor.decode(after);
    } catch {
      check(false, 400, 'Invalid comparison cursor');
    }
  }
  const counts = { total: 0 };
  const items = [];
  let next = null;
  let position;
  const batch = [];
  const flush = async () => {
    const details = items.length < size && keyOf(batch[batch.length - 1]._id) > last;
    const resolve = await loadBatch(user, access, batch, details);
    batch.forEach(({ _id, before, after: current }) => {
      const { kind, id: entityId } = _id;
      const left = resolve(_id, before, from);
      const right = resolve(_id, current, to);
      if (!left && !right) return;
      const change = classify(kind, left, right);
      if (!change) return;
      counts.total += 1;
      counts[change] = (counts[change] || 0) + 1;
      const key = keyOf(_id);
      if (key <= last) return;
      if (items.length < size) {
        const expose = (row) =>
          kind === 'member' && row ? { ...coverage.publicRecord(kind, row), name: row.name } : row;
        items.push({
          kind,
          entityId,
          change,
          before: expose(left),
          after: expose(right),
        });
        position = key;
      } else if (!next) next = cursor.encode([to, position]);
    });
    batch.length = 0;
  };
  // eslint-disable-next-line no-restricted-syntax
  for await (const row of differences(discoveryId, from, to)) {
    const onPage = items.length < size && keyOf(row._id) > last;
    // Separate the cursor boundary and reference kinds: a one-item request
    // must not issue one permission query per hidden card.
    if (
      batch.length &&
      (batch[0]._id.kind !== row._id.kind || (onPage && keyOf(batch[0]._id) <= last))
    ) {
      await flush();
    }
    batch.push(row);
    const hydrate = items.length < size && onPage && row._id.kind !== 'link';
    const capacity = hydrate ? Math.min(32, size - items.length) : 32;
    if (batch.length === capacity) await flush();
  }
  if (batch.length) await flush();
  // Enrich only displayed records, after classifying stored changes. Derived
  // coverage changes alone must not multiply the comparison count.
  await coverage.projectEvents(discoveryId, from, items, 'before');
  await coverage.projectEvents(discoveryId, to, items, 'after');
  await scope(user, discoveryId);
  return { items, counts, next, ...(includeStart && { start: cursor.encode([to, last]) }) };
};

const exportFindings = async (user, discoveryId, format, snapshotId) => {
  check(['md', 'pdf'].includes(format));
  const { discovery } = await scope(user, discoveryId);
  const revision =
    snapshotId == null ? discovery.revision : await captured(discoveryId, snapshotId);
  const records = await versions(discoveryId, revision, ['document']).toArray();
  const item = records.find(({ _id }) => _id.kind === 'discovery')?.record;
  const report = records.find(
    ({ _id, record }) => _id.kind === 'document' && record.type === 'findings',
  )?.record;
  check(item && report, 404, 'Findings not found');
  check(Buffer.byteLength(report.text) <= maxBytes, 413, 'Document too large');
  const pdf = format === 'pdf';
  const buffer = pdf
    ? await renderPdf({
        title: item.title,
        project: await projectName(discovery.projectId),
        date: report.updatedAt,
        revision: report.revision,
        text: report.text,
      }).catch((error) => {
        if (error.status) throw new DiscoveryError(error.status, error.message);
        throw error;
      })
    : Buffer.from(report.text);
  await scope(user, discoveryId);
  return {
    buffer,
    mimeType: pdf ? 'application/pdf' : 'text/markdown; charset=utf-8',
    filename: `findings-r${revision}.${format}`,
  };
};

module.exports = { commands, at, compare, exportFindings };
