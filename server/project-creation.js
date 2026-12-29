const { createHash } = require('node:crypto');

const { collection, sessionOptions } = require('./db/mongo');
const { check } = require('./discovery/errors');

const lifetime = 24 * 60 * 60 * 1000;
const keyFormat = /^\d{13}-[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Called inside the same transaction that creates an item and its memberships.
// The operation's issue time is part of the key: after TTL cleanup, a delayed
// replay must not become a fresh create. Request/event IDs are not receipts.
const begin = async ({ userId, projectId, kind, key, payload }) => {
  if (key === undefined) return { finish: async () => {} };
  const options = sessionOptions();
  check(options.session?.inTransaction(), 500, 'Transaction required');
  check(typeof key === 'string' && keyFormat.test(key), 400, 'Invalid creation key');
  const issued = Number(key.slice(0, 13));
  const now = Date.now();
  check(issued <= now + 5 * 60 * 1000, 400, 'Invalid creation time');
  const expiresAt = new Date(issued + lifetime);
  check(expiresAt.getTime() > now, 409, 'Creation request expired; check the project');

  // Serialize competing attempts before looking up the receipt, and ensure a
  // concurrent manager removal conflicts even when a result already exists.
  const manager = await collection('project_manager').updateOne(
    { project_id: projectId, user_id: userId },
    { $inc: { creation_guard: 1 } },
    options,
  );
  check(manager.matchedCount, 404, 'Project not found');
  const receipts = collection('browser_create_receipt');
  const _id = hash([userId, projectId, kind, key]);
  const fingerprint = hash(payload);
  const existing = await receipts.findOne({ _id }, options);
  if (existing) {
    check(existing.fingerprint === fingerprint, 409, 'Creation request changed');
    return { id: existing.itemId };
  }
  return {
    finish: (itemId) => receipts.insertOne({ _id, fingerprint, itemId, expiresAt }, options),
  };
};

module.exports = { begin };
