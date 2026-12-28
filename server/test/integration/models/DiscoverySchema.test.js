const assert = require('node:assert/strict');
const { ensureSchema } = require('../../../db/schema');

describe('Discovery schema', () => {
  it('initializes twice without modifying existing records or allocating identities', async () => {
    const { db } = sails.getDatastore().manager;
    const board = { _id: 'schema-board', ticket_counters: { FR: 42 }, ticket_prefix: 'WS' };
    const user = { _id: 'schema-user', name: 'Existing', email: 'schema@example.test' };
    await db.collection('board').insertOne(board);
    await db.collection('user_account').insertOne(user);
    const sequence = await db.collection('planner_sequence').findOne({ _id: 'main' });
    try {
      await ensureSchema(db);
      await ensureSchema(db);
      assert.deepEqual(await db.collection('board').findOne({ _id: board._id }), board);
      assert.deepEqual(await db.collection('user_account').findOne({ _id: user._id }), user);
      assert.deepEqual(await db.collection('planner_sequence').findOne({ _id: 'main' }), sequence);
      // eslint-disable-next-line no-restricted-syntax
      for (const name of ['discovery', 'discovery_member', 'discovery_link', 'discovery_version']) {
        // eslint-disable-next-line no-await-in-loop
        const indexes = await db.collection(name).indexes();
        assert.ok(indexes.length > 1, name);
        if (name !== 'discovery') assert.ok(indexes.some((entry) => entry.unique));
      }
    } finally {
      await db.collection('board').deleteOne({ _id: board._id });
      await db.collection('user_account').deleteOne({ _id: user._id });
    }
  });
});
