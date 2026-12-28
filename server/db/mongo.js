const { AsyncLocalStorage } = require('async_hooks');
const { Long, MongoClient } = require('mongodb');

const { getMongoUri } = require('../utils/database-config');

// Sails can reload this module while previously loaded hooks still reference
// it. Those hooks, Waterline and raw register writes must share one session
// for the same async call chain, including nested commands.
const contextKey = Symbol.for('planner.mongo.transactions');
if (!globalThis[contextKey]) globalThis[contextKey] = new AsyncLocalStorage();
const transactions = globalThis[contextKey];

const connect = async () => {
  const uri = getMongoUri();
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });

  try {
    await client.connect();
    const db = client.db();
    const hello = await db.command({ hello: 1 });
    if (!hello.setName) {
      throw new Error('Planner requires a MongoDB replica set for transactions.');
    }
    return { client, db };
  } catch (error) {
    await client.close();
    throw error;
  }
};

const sessionOptions = () => ({ session: transactions.getStore() });

// Waterline wraps adapter failures. Unwrap retryable MongoDB errors so the
// driver can retry the entire transaction rather than a single write.
const transact = ({ client }, work) => {
  if (transactions.getStore()) {
    return work();
  }

  return client.withSession((session) =>
    session.withTransaction(
      () =>
        transactions.run(session, async () => {
          try {
            return await work();
          } catch (error) {
            // The adapter and this hook can have different driver constructors
            // after a Sails reload. Return the original labeled error to the
            // session's own driver, which checks its type before retrying.
            if (error.raw?.hasErrorLabel?.('TransientTransactionError')) {
              throw error.raw;
            }
            throw error;
          }
        }),
      { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
    ),
  );
};

const getManager = () => sails.getDatastore().manager;

const transaction = (work) => transact(getManager(), work);
const collection = (name) => getManager().db.collection(name);

// Preserve decimal-string IDs (and their chronological sort order) for API
// consumers, cursor pagination and preallocating IDs for related documents.
// Allocate outside transactions: retries can leave harmless gaps, but a
// global counter is never locked for the duration of a board operation.
const reserveIds = async (db, total) => {
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new Error('Invalid ID allocation size');
  }
  if (total === 0) return [];

  const { value } = await db
    .collection('planner_sequence')
    .findOneAndUpdate(
      { _id: 'main' },
      { $inc: { value: Long.fromNumber(total) } },
      { returnDocument: 'after', promoteLongs: false, writeConcern: { w: 'majority' } },
    );
  const first = value.toBigInt() - BigInt(total) + 1n;
  return Array.from({ length: total }, (_, offset) => String(first + BigInt(offset)));
};

module.exports = {
  connect,
  transact,
  transaction,
  sessionOptions,
  collection,
  reserveIds,
  generateIds: (total) => reserveIds(getManager().db, total),
};
