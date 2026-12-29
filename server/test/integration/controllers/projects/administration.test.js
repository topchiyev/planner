const assert = require('node:assert/strict');
const { collection, generateIds } = require('../../../../db/mongo');
const { account, setup } = require('./fixture');

// One actual Sails Socket.IO request with an acknowledgement. Do not rely on
// the browser workspace (or a mock req) to verify null/unknown key handling.
const socketCall = ({ authorization }, method, path, data) =>
  new Promise((resolve, reject) => {
    const socket = new globalThis.WebSocket(
      `ws://127.0.0.1:${sails.config.port}/socket.io/?EIO=4&transport=websocket&__sails_io_sdk_version=1.2.1`,
    );
    const timer = setTimeout(() => socket.close(), 5000);
    socket.onclose = () => {
      clearTimeout(timer);
      reject(new Error('Missing socket acknowledgement'));
    };
    socket.onmessage = ({ data: packet }) => {
      if (packet.startsWith('0')) socket.send('40');
      if (packet.startsWith('40')) {
        const message = { url: `/api/${path}`, headers: { authorization }, data };
        socket.send(`421${JSON.stringify([method, message])}`);
      }
      if (packet.startsWith('431')) {
        resolve(JSON.parse(packet.slice(3))[0]);
        socket.close();
      }
    };
  });

const assertPublic = (project) => {
  [
    'type',
    'ownerProjectManagerId',
    'owner_project_manager_id',
    'tabs_revision',
    '_managementLock',
  ].forEach((key) => {
    assert.equal(Object.hasOwn(project, key), false, key);
  });
};

// Keep socket requests serial so each failure identifies the exact client payload.
/* eslint-disable no-restricted-syntax, no-await-in-loop */
describe('Project administration', function suite() {
  this.timeout(60000);

  it('creates without a type and grants only the creator; rejects an ordinary member', async () => {
    for (const role of [User.Roles.ADMIN, User.Roles.PROJECT_OWNER]) {
      const actor = await account(role);
      const { body } = await actor
        .call('post', 'projects', { name: 'New project', description: null })
        .expect(200);
      assertPublic(body.item);
      const { id } = body.item;
      assertPublic(await collection('project').findOne({ _id: id }));
      const managers = await ProjectManager.qm.getByProjectId(id);
      assert.deepEqual(
        managers.map(({ userId }) => userId),
        [actor.user.id],
      );
      assert.equal(body.included.projectManagers[0].id, managers[0].id);
      assert.equal(await Board.count({ projectId: id }), 0);
    }
    const member = await account(User.Roles.BOARD_USER);
    await member.call('post', 'projects', { name: 'Forbidden creation' }).expect(404);
    assert.equal(await Project.count({ name: 'Forbidden creation' }), 0);
  });

  it('rolls back project creation if the initial manager cannot be saved', async () => {
    const creator = await account(User.Roles.ADMIN);
    const { createOne } = ProjectManager.qm;
    try {
      ProjectManager.qm.createOne = () => {
        throw new Error('injected grant failure');
      };
      await assert.rejects(
        Project.qm.createOne({ name: 'No manager' }, creator),
        /injected grant failure/,
      );
    } finally {
      ProjectManager.qm.createOne = createOne;
    }
    assert.equal(await Project.count({ name: 'No manager' }), 0);
  });

  it('lists projects without exposing private order fields and supports exclusions', async () => {
    const { project } = await setup();
    await collection('project').updateOne({ _id: project.id }, { $set: { tabs_revision: 3 } });
    const ids = (projects) => projects.map(({ id }) => id);
    const all = await Project.qm.getAll();
    assertPublic(all.find(({ id }) => id === project.id));
    assert.deepEqual(ids(await Project.qm.getAll({ exceptIdOrIds: [] })), ids(all));
    assert.deepEqual(
      ids(await Project.qm.getAll({ exceptIdOrIds: [project.id] })),
      ids(all).filter((id) => id !== project.id),
    );
  });

  for (const transport of ['http', 'socket']) {
    const send = async (actor, method, path, data, status) => {
      if (transport === 'socket') {
        const result = await socketCall(actor, method, path, data);
        assert.equal(result.statusCode, status, JSON.stringify(result.body));
        return result.body;
      }
      return (await actor.call(method, path, data).expect(status)).body;
    };

    it(`${transport}: rejects obsolete fields including null, without partial writes`, async () => {
      const { creator, project, path } = await setup();
      for (const legacy of [
        { type: 'private' },
        { type: 'shared' },
        { type: null },
        { ownerProjectManagerId: null },
        { ownerProjectManagerId: '123' },
        { owner_project_manager_id: null },
      ]) {
        const input = { name: 'Obsolete write', ...legacy };
        const creation = await send(creator, 'post', 'projects', input, 400);
        const update = await send(creator, 'patch', path, { ...input, isFavorite: true }, 400);
        [creation, update].forEach((response) => assert.match(response.message, /reload/i));
      }
      assert.equal(await Project.count({ name: 'Obsolete write' }), 0);
      assert.equal((await Project.qm.getOneById(project.id)).name, project.name);
      assert.equal(await ProjectFavorite.count({ projectId: project.id }), 0);
      await send(creator, 'patch', path, {}, 400);
      await send(creator, 'patch', path, { notAField: true }, 400);
      await send(creator, 'patch', path, { isHidden: 'invalid' }, 400);
      await send(creator, 'patch', path, { description: 'Updated' }, 200);
    });

    it(`${transport}: checks project access before any field or favorite validation`, async () => {
      const { project, path } = await setup();
      const outsider = await account(User.Roles.PROJECT_OWNER);
      const member = await account(User.Roles.BOARD_USER);
      const [discoveryId, id] = await generateIds(2);
      await collection('discovery').insertOne({
        _id: discoveryId,
        projectId: project.id,
        status: 'active',
      });
      await collection('discovery_member').insertOne({
        _id: id,
        projectId: project.id,
        discoveryId,
        userId: member.user.id,
      });
      for (const actor of [outsider, member]) {
        for (const data of [
          {},
          { unknown: 1 },
          { isFavorite: true },
          { name: 'Change' },
          { isHidden: 'invalid' },
          { isFavorite: true, ownerProjectManagerId: null },
        ]) {
          const response = await send(actor, 'patch', path, data, 404);
          assert.doesNotMatch(JSON.stringify(response), /Restricted title|reload|isHidden/i);
        }
      }
      assert.equal((await Project.qm.getOneById(project.id)).name, project.name);
      assert.equal(await ProjectFavorite.count({ projectId: project.id }), 0);
    });
  }
});
