const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const request = require('supertest');

const { collection, generateIds, sessionOptions, transaction } = require('../../../db/mongo');

const account = (role) =>
  User.qm.createOne({ email: `${randomUUID()}@example.test`, name: 'Test', role });

const authorize = async (user) => {
  const { token } = sails.helpers.utils.createJwtToken(user.id, new Date(), 3600);
  await Session.qm.createOne({ userId: user.id, accessToken: token, remoteAddress: '127.0.0.1' });
  return `Bearer ${token}`;
};

const setup = async () => {
  const owner = await account(User.Roles.ADMIN);
  const { project } = await Project.qm.createOne(
    { name: 'Private project', type: Project.Types.PRIVATE },
    { user: owner },
  );
  const [discoveryId] = await generateIds(1);
  const discovery = {
    _id: discoveryId,
    projectId: project.id,
    status: 'archived',
    title: 'Evidence',
    revision: 1,
  };
  return { owner, project, discovery, discoveryId, api: request(sails.hooks.http.app) };
};

describe('Discovery project boundaries', function suite() {
  this.timeout(30000);

  it('refuses archived-only project and private owner deletion without collateral cleanup', async () => {
    const { owner, project, discovery, discoveryId, api } = await setup();
    await collection('discovery').insertOne(discovery);
    const auth = await authorize(owner);
    await api.delete(`/api/projects/${project.id}`).set('Authorization', auth).expect(422);
    await api.delete(`/api/users/${owner.id}`).set('Authorization', auth).expect(422);
    assert.ok(await ProjectManager.qm.getOneByProjectIdAndUserId(project.id, owner.id));
    assert.ok(await Project.qm.getOneById(project.id));
    assert.ok(await collection('discovery').findOne({ _id: discoveryId }));
    await collection('discovery').deleteOne({ _id: discoveryId });
    await api.delete(`/api/projects/${project.id}`).set('Authorization', auth).expect(200);
  });

  it('serializes a project write plus Discovery insertion against deletion', async () => {
    const { project, discovery, discoveryId } = await setup();
    const create = transaction(async () => {
      const updated = await Project.qm.updateOne(project.id, { name: 'Locked for creation' });
      if (!updated) return false;
      await collection('discovery').insertOne(discovery, sessionOptions());
      return true;
    });
    const remove = Project.qm.deleteOne(project.id).catch((error) => {
      assert.equal(error.message, 'mustNotHaveDiscoveries');
      return null;
    });
    const [created, deleted] = await Promise.all([create, remove]);
    assert.equal(created, !deleted);
    assert.equal(!!(await Project.qm.getOneById(project.id)), created);
    assert.equal(!!(await collection('discovery').findOne({ _id: discoveryId })), created);
  });

  it('keeps Discovery readers separate from project and board events, filtering inactive users', async () => {
    const { project, discovery, discoveryId } = await setup();
    const member = await account(User.Roles.BOARD_USER);
    await collection('discovery').insertOne(discovery);
    const [id] = await generateIds(1);
    await collection('discovery_member').insertOne({
      _id: id,
      projectId: project.id,
      discoveryId,
      userId: member.id,
    });
    const board = await Board.create({
      projectId: project.id,
      name: 'Private',
      position: 100,
    }).fetch();
    const scoper = sails.helpers.projects.makeScoper.with({ record: project, board });
    assert.ok((await scoper.getDiscoveryRelatedUserIds()).includes(member.id));
    assert.ok(!(await scoper.getProjectRelatedUserIds()).includes(member.id));
    assert.ok(!(await scoper.getBoardRelatedUserIds()).includes(member.id));
    await User.qm.updateOne(member.id, { isDeactivated: true });
    assert.ok(!(await scoper.getDiscoveryRelatedUserIds()).includes(member.id));
  });

  it('invalidates a removed manager without sending board or roster events to Discovery-only members', async () => {
    const owner = await account(User.Roles.ADMIN);
    const manager = await account(User.Roles.PROJECT_OWNER);
    const member = await account(User.Roles.BOARD_USER);
    const { project } = await Project.qm.createOne(
      { name: 'Shared', type: Project.Types.SHARED },
      { user: owner },
    );
    const record = await ProjectManager.qm.createOne({ projectId: project.id, userId: manager.id });
    const [discoveryId, id] = await generateIds(2);
    await collection('discovery').insertOne({
      _id: discoveryId,
      projectId: project.id,
      status: 'active',
      revision: 1,
    });
    await collection('discovery_member').insertOne({
      _id: id,
      projectId: project.id,
      discoveryId,
      userId: member.id,
    });
    const events = [];
    const { broadcast } = sails.sockets;
    sails.sockets.broadcast = (...args) => events.push(args);
    try {
      await sails.helpers.projectManagers.deleteOne.with({
        record,
        project,
        user: manager,
        actorUser: owner,
      });
      await sails.helpers.projects.updateOne.with({
        record: project,
        values: { name: 'New name' },
        actorUser: owner,
      });
    } finally {
      sails.sockets.broadcast = broadcast;
    }
    const forUser = (user) => events.filter(([room]) => room === `user:${user.id}`);
    assert.deepEqual(forUser(member), [[`user:${member.id}`, 'discoveryUpdate', {}]]);
    assert.ok(forUser(manager).some(([, event]) => event === 'discoveryUpdate'));
  });

  it('returns only project identity, never managers, boards or accounts; removal revokes the same session', async () => {
    const { project, discovery, discoveryId, owner, api } = await setup();
    const member = await account(User.Roles.BOARD_USER);
    const auth = await authorize(member);
    await collection('discovery').insertOne(discovery);
    const [id] = await generateIds(1);
    await collection('discovery_member').insertOne({
      _id: id,
      projectId: project.id,
      discoveryId,
      userId: member.id,
    });
    const board = await Board.create({
      projectId: project.id,
      name: 'Private',
      position: 100,
    }).fetch();
    const get = (path) => api.get(`/api/${path}`).set('Authorization', auth);
    const index = await get('projects').expect(200);
    const detail = await get(`projects/${project.id}`).expect(200);
    const shell = { id: project.id, name: project.name };
    assert.deepEqual(index.body.items, [shell]);
    assert.deepEqual(detail.body.item, shell);
    [index, detail].forEach(({ body }) => {
      Object.values(body.included).forEach((items) => assert.deepEqual(items, []));
    });
    await get(`boards/${board.id}`).expect(404);
    await get(`users/${owner.id}`).expect(404);
    await get('users').expect(403);
    await collection('discovery_member').deleteOne({ _id: id });
    await get(`projects/${project.id}`).expect(404);
    assert.deepEqual((await get('projects').expect(200)).body.items, []);
  });
});
