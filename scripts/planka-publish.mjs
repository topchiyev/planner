import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { mappedRecords, liveTables } from './planka-snapshot.mjs';
import { MigrationError } from './planka-source.mjs';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const { ensureSchema, seedDefaults, workspaceCollections } = require('./db/schema');
const { Long } = require('mongodb');
const fail = (message) => {
  throw new MigrationError(message);
};
const seed = seedDefaults();
const options = { promoteLongs: false };
const guard = 'planner_import_guard';
const policy = { writeConcern: { w: 'majority' } };

export async function reserveDestination(db, { run, projectPolicy }, checkClean) {
  const marker = await db.collection(guard).findOne({ _id: 'main' });
  if (marker) {
    if (marker.run !== run || marker.projectPolicy !== projectPolicy)
      fail('Planner database belongs to another import or project policy.');
    return;
  }
  await checkClean(db);
  try {
    await db
      .collection(guard)
      .insertOne({ _id: 'main', run, projectPolicy, committed: false }, policy);
  } catch (error) {
    fail('The Planner import guard could not be acquired.');
  }
}

function defaultRecord(table, doc) {
  if (!Object.hasOwn(seed, table) || !doc) return false;
  const { _id, user_limit_revision: revision, ...data } = doc;
  if (
    revision !== undefined &&
    (table !== 'internal_config' || !Number.isSafeInteger(revision) || revision < 0)
  )
    return false;
  return (
    Object.keys(data).length === Object.keys(seed[table]).length &&
    Object.entries(seed[table]).every(([key, value]) => {
      if (value instanceof Date) return data[key] instanceof Date;
      if (Long.isLong(value)) return Long.isLong(data[key]) && value.equals(data[key]);
      return Object.hasOwn(data, key) && data[key] === value;
    })
  );
}

async function upsertExact(db, table, doc) {
  const collection = db.collection(table);
  const existing = await collection.findOne({ _id: doc._id }, options);
  if (existing) {
    if (isDeepStrictEqual(existing, doc)) return;
    if (!defaultRecord(table, existing))
      fail('An unexpected Planner record appeared during publication.');
    if (!(await collection.replaceOne(existing, doc, policy)).matchedCount)
      fail('A Planner destination seed changed during publication.');
  } else await collection.insertOne(doc, policy);
}

export async function publishRows(db, file, snapshot, signal) {
  await ensureSchema(db);
  // Sequential writes are deliberately restartable without replacing workspace
  // rows. On resume an exact row is accepted; any different row is a hard stop.
  for await (const [table, doc] of mappedRecords(file, snapshot)) {
    signal.throwIfAborted();
    await upsertExact(db, table, doc);
  }
  await upsertExact(db, 'planner_sequence', {
    _id: 'main',
    value: Long.fromBigInt(snapshot.highest),
  });
  const allowed = new Set([guard, ...Object.keys(seed), ...workspaceCollections]);
  if (
    (await db.listCollections({}, { nameOnly: true }).toArray()).some(
      ({ name }) => !allowed.has(name),
    )
  ) {
    fail('An unexpected collection appeared in the Planner destination during publication.');
  }
  for (const table of workspaceCollections.filter((name) => !liveTables.includes(name))) {
    if (await db.collection(table).countDocuments())
      fail('Planner contains unexpected active browser grants.');
  }
  for (const table of liveTables) {
    if ((await db.collection(table).countDocuments()) !== snapshot.counts[table])
      fail('Planner row counts do not match the Planka snapshot.');
  }
  for await (const [table, expected] of mappedRecords(file, snapshot)) {
    const actual = await db.collection(table).findOne({ _id: expected._id }, options);
    if (!isDeepStrictEqual(actual, expected))
      fail('A Planner record does not match the verified Planka snapshot.');
  }
}

export async function commitDestination(db, { run, projectPolicy }) {
  const result = await db
    .collection(guard)
    .updateOne({ _id: 'main', run, projectPolicy }, { $set: { committed: true } }, policy);
  if (!result.matchedCount) fail('The Planner database import guard changed before commit.');
}
