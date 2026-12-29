const { collection, generateIds, sessionOptions } = require('../db/mongo');
const { validId, present } = require('./access');
const { check } = require('./errors');
const { content } = require('./head');

const kinds = [
  'topic',
  'question',
  'answer',
  'comment',
  'document',
  'source',
  'snapshot',
  'member',
  'link',
];
const records = (kind) => {
  check(kinds.includes(kind));
  return collection(`discovery_${kind}`);
};
const rows = async (discoveryId, kind, filter = {}) =>
  records(kind)
    .find({ ...filter, discoveryId }, sessionOptions())
    .map(present)
    .toArray();

// Every call belongs to a single transaction attempt. Never reuse this journal after a retry.
const journal = (access, user, options, reason) => {
  const { discovery } = access;
  const { id: discoveryId } = discovery;
  const revision = discovery.revision + 1;
  const now = new Date();
  const events = [];
  const alerts = [];
  const channel = options.channel || 'browser';

  const record = (kind, entityId, value, { source = value, memberChange } = {}) => {
    events.push({
      discoveryId,
      revision,
      ordinal: events.length,
      kind,
      entityId,
      ...(kind === 'link' && { cardId: source.cardId }),
      ...(memberChange && { memberChange }),
      record: value ? structuredClone(value) : null,
      userId: user.id,
      channel,
      reason: typeof reason === 'string' ? reason.slice(0, 4096) : null,
      createdAt: now,
    });
  };

  const get = async (kind, id) => {
    check(validId(id));
    const row = await records(kind).findOne({ _id: id, discoveryId }, sessionOptions());
    return row && present(row);
  };

  const put = async (kind, { id, ...fields }) => {
    const existing = id && (await get(kind, id));
    // Sources are allocated during private staging, then promoted once.
    check(!id || existing || kind === 'source', 404, 'Record not found');
    const key = id || (await generateIds(1))[0];
    const row = {
      ...fields,
      _id: key,
      discoveryId,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      revision,
    };
    if (existing) {
      await records(kind).replaceOne({ _id: key, discoveryId }, row, sessionOptions());
    } else {
      await records(kind).insertOne(row, sessionOptions());
    }
    const result = present(row);
    record(kind, key, result);
    return result;
  };

  // Unlike put, keep the creation revision used by directed questions and unread alerts.
  const updateMemberDescription = async (userId, roleDescription) => {
    const row = await records('member').findOneAndUpdate(
      { discoveryId, userId },
      roleDescription
        ? { $set: { roleDescription, updatedAt: now } }
        : { $set: { updatedAt: now }, $unset: { roleDescription: '' } },
      { ...sessionOptions(), returnDocument: 'after' },
    );
    check(row, 404, 'Member not found');
    record('member', row._id, present(row), { memberChange: 'roleDescription' });
  };

  const remove = async (kind, id) => {
    check(validId(id));
    const row = await records(kind).findOneAndDelete({ _id: id, discoveryId }, sessionOptions());
    check(row, 404, 'Record not found');
    record(kind, id, null, { source: row });
    return present(row);
  };

  const commit = async () => {
    const { id, ...head } = content(discovery);
    const updated = { ...head, revision, updatedAt: now };
    // A settings change clears values explicitly (empty strings/arrays).
    // Never overwrite the strip rank when advancing the content revision.
    const result = await collection('discovery').updateOne(
      { _id: id, revision: revision - 1 },
      { $set: updated },
      sessionOptions(),
    );
    check(result.matchedCount, 409, 'Discovery changed; refresh');
    if (!events.length || discovery.revision === 0 || options.settings) {
      record('discovery', id, { ...updated, id });
    }
    await collection('discovery_version').insertMany(events, sessionOptions());
  };

  const ctx = {
    ...access,
    user,
    channel,
    grantId: options.grantId,
    revision,
    all: (kind, filter) => rows(discoveryId, kind, filter),
    get,
    put,
    updateMemberDescription,
    remove,
    alert: (userIds, type, data) => alerts.push({ userIds, type, data }),
  };
  return { ctx, commit, alerts };
};

module.exports = { journal, kinds, rows };
