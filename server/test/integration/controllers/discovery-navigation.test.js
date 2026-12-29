const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const request = require('supertest');

const { collection } = require('../../../db/mongo');
const { execute, read, destroy } = require('../../../discovery');
const { discoveryReads } = require('../../../mcp/discovery-reads');
const { fixture, account } = require('../../helpers/discovery');
const tabs = require('../../../project-tabs');

const auth = async (user) => {
  const { token } = sails.helpers.utils.createJwtToken(user.id, new Date(), 3600);
  await Session.qm.createOne({
    userId: user.id,
    accessToken: token,
    remoteAddress: '127.0.0.1',
  });
  return { Authorization: `Bearer ${token}` };
};

const key = () => `${Date.now()}-${randomUUID()}`;

describe('Discovery placement and browser creation receipts', function suite() {
  this.timeout(30000);

  it('distinguishes simultaneous same-name creates and commits one item and one event per operation', async () => {
    const { project, manager } = await fixture();
    const second = await account('Second manager', User.Roles.PROJECT_OWNER);
    await ProjectManager.qm.createOne({
      projectId: project.id,
      userId: second.id,
    });
    const owner = await auth(manager);
    const peer = await auth(second);
    const creationKey = key();
    const input = { projectId: project.id, title: 'Eligibility', creationKey };
    const create = (headers, data = input) =>
      request(sails.hooks.http.app).post('/api/discoveries').set(headers).send(data);
    const before = await tabs.list(project.id, manager.id);
    const [original, repeat, other] = await Promise.all([
      create(owner).expect(200),
      create(owner).expect(200),
      create(peer).expect(200),
    ]);
    assert.deepEqual(repeat.body, original.body);
    const { id } = original.body;
    assert.notEqual(other.body.id, id);
    await create(owner, { ...input, title: 'Changed' }).expect(409);
    await create(owner, {
      ...input,
      creationKey: `1000000000000-${randomUUID()}`,
    }).expect(409);
    await create(owner, { ...input, creationKey: '' }).expect(400);
    const after = await tabs.list(project.id, manager.id);
    assert.equal(after.revision, before.revision + 2);
    assert.deepEqual(
      new Set(after.items.slice(-2).map((item) => item.id)),
      new Set([id, other.body.id]),
    );
    assert.equal(await collection('discovery_member').countDocuments({ discoveryId: id }), 1);
    assert.equal(
      await collection('discovery_version').countDocuments({
        discoveryId: id,
        kind: 'discovery',
      }),
      1,
    );
    assert.equal(await collection('browser_create_receipt').countDocuments({ itemId: id }), 1);
    await ProjectManager.qm.delete({
      projectId: project.id,
      userId: second.id,
    });
    await create(peer).expect(404);
    await destroy(manager, id, {
      confirm: true,
      expectedRevision: original.body.revision,
    });
    await create(owner).expect(404);
    assert.equal((await tabs.list(project.id, manager.id)).items.length, before.items.length + 1);
  });

  it('preserves the private rank through content commits without journaling or exposing it', async () => {
    const { project, manager, discoveryId, run } = await fixture();
    const other = await execute(manager, null, 'create', {
      projectId: project.id,
      title: 'Review',
    });
    const initial = await tabs.list(project.id, manager.id);
    const head = () => collection('discovery').findOne({ _id: discoveryId });
    const original = await head();
    await tabs.move(project.id, manager.id, {
      item: { type: 'discovery', id: discoveryId },
      before: null,
      expectedRevision: initial.revision,
    });
    const moved = await head();
    assert.equal(moved.revision, original.revision);
    assert.ok(Number.isSafeInteger(moved.navigation_rank));
    assert.notEqual(moved.navigation_rank, original.navigation_rank);
    await run('settings', { title: 'Entry deadlines', description: '' });
    const snapshot = await run('snapshot', {
      title: 'Initial scope',
      reason: 'Baseline',
      summary: 'Scope agreed',
    });
    const after = await tabs.list(project.id, manager.id);
    assert.deepEqual(
      after.items.map((item) => item.id),
      [other.id, discoveryId],
    );
    assert.equal(after.revision, initial.revision + 1);
    assert.equal((await head()).navigation_rank, moved.navigation_rank);
    const tool = discoveryReads.find(({ name }) => name === 'get_discovery');
    const views = [
      await read(manager, discoveryId),
      await read(manager, discoveryId, {
        view: 'history',
        kind: 'discovery',
        entityId: discoveryId,
      }),
      await read(manager, discoveryId, {
        view: 'snapshot',
        snapshotId: snapshot.id,
      }),
      await tool.run({ user: manager }, { discoveryId }),
      await tool.run({ user: manager }, { discoveryId, snapshotId: snapshot.id }),
    ];
    views.forEach((view) => {
      const json = JSON.stringify(view);
      assert.match(json, /Entry deadlines/);
      assert.doesNotMatch(json, /navigation_rank|navigationRank|tabs_revision|tabsRevision/);
    });
  });
});
