const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const request = require('supertest');

const { sessionOptions, collection } = require('../../../db/mongo');
const { execute } = require('../../../discovery');
const { account } = require('../../helpers/discovery');

const key = (time = Date.now()) => `${time}-${randomUUID()}`;
const client = async (user) => {
  const { token } = sails.helpers.utils.createJwtToken(user.id, new Date(), 3600);
  await Session.qm.createOne({
    userId: user.id,
    accessToken: token,
    remoteAddress: '127.0.0.1',
  });
  return (method, path) =>
    request(sails.hooks.http.app)[method](`/api/${path}`).set('Authorization', `Bearer ${token}`);
};

const setup = async () => {
  const user = await account('Manager', User.Roles.PROJECT_OWNER);
  const { project } = await Project.qm.createOne({ name: 'Board tabs' }, { user });
  const api = await client(user);
  const path = `projects/${project.id}`;
  const create = (values, sender = api) => sender('post', `${path}/boards`).send(values);
  const tabs = async () => (await api('get', `${path}/tabs`).expect(200)).body;
  return { user, project, api, create, tabs };
};

const capture = async (action) => {
  const { broadcast } = sails.sockets;
  const events = [];
  sails.sockets.broadcast = (room, event, data, excluded) => {
    if (['boardCreate', 'boardUpdate', 'boardDelete', 'projectTabsUpdate'].includes(event)) {
      events.push({ room, event, data, excluded: !!excluded, session: sessionOptions().session });
    }
  };
  try {
    await action(events);
    assert.ok(events.every(({ session }) => !session));
    assert.doesNotMatch(JSON.stringify(events), /navigation_rank|tabs_revision|creationKey/);
  } finally {
    sails.sockets.broadcast = broadcast;
  }
};

describe('Public board placement and creation receipts', function suite() {
  this.timeout(30000);

  it('commits simultaneous identical submissions once and replays the original actor’s board', async () => {
    const { user, project, create, tabs } = await setup();
    const other = await account('Second manager', User.Roles.PROJECT_OWNER);
    await ProjectManager.qm.createOne({
      projectId: project.id,
      userId: other.id,
    });
    const second = await client(other);
    const payload = { name: 'Registration', position: 100, creationKey: key() };
    await capture(async (events) => {
      const [first, retry] = await Promise.all([
        create(payload).expect(200),
        create(payload).expect(200),
      ]);
      const { item, included } = first.body;
      assert.deepEqual(retry.body, first.body);
      assert.doesNotMatch(JSON.stringify(first.body), /navigation_rank|creationKey/);
      assert.equal(included.boardMemberships.length, 1);
      assert.equal(included.boardMemberships[0].userId, user.id);
      assert.equal(await BoardMembership.count({ boardId: item.id }), 1);
      assert.equal(await List.count({ boardId: item.id }), 2);
      const delivered = events.filter(
        ({ room, event }) => room === `user:${user.id}` && event === 'boardCreate',
      );
      assert.equal(delivered.length, 1);
      assert.equal(delivered[0].excluded, false, 'the submitting socket must receive the board');
      assert.equal(delivered[0].data.item.id, item.id);
      const sameName = await create(payload, second).expect(200);
      assert.notEqual(sameName.body.item.id, item.id);
      const before = await tabs();
      assert.equal(before.items.length, 2);
      assert.equal(before.revision, 2);
      events.splice(0);
      const replay = await create({
        ...payload,
        requestId: 'new-connection',
      }).expect(200);
      assert.equal(replay.body.item.id, item.id);
      assert.deepEqual(replay.body.included, included);
      await create({ ...payload, name: 'Changed' }).expect(409);
      await create({ ...payload, position: 200 }).expect(409);
      assert.deepEqual(await tabs(), before);
      assert.deepEqual(events, []);
    });
  });

  it('appends a delayed submission after all intervening boards and investigations', async () => {
    const { user, project, create, tabs } = await setup();
    const delayed = { name: 'Last', creationKey: key() };
    await create({ name: 'A', position: 65536 }).expect(200);
    await create({ name: 'B', position: 131072 }).expect(200);
    await execute(user, null, 'create', { projectId: project.id, title: 'Review' });
    const first = await create(delayed).expect(200);
    assert.ok(first.body.item.position > 131072);
    await create(delayed).expect(200);
    await create({ ...delayed, position: 65536 }).expect(409);
    assert.deepEqual(
      (await tabs()).items.map(({ name }) => name),
      ['A', 'B', 'Review', 'Last'],
    );
  });

  ['create', 'replay', 'move'].forEach((operation) => {
    it(`rechecks active management when deactivation races ${operation}`, async () => {
      const { user, project, create, tabs, api } = await setup();
      const original = { name: 'First', creationKey: key() };
      await create(original).expect(200);
      await create({ name: 'Next' }).expect(200);
      const { items, revision } = await tabs();
      const lock = Project.qm.lockAccount;
      let paused = false;
      Project.qm.lockAccount = async (id) => {
        if (id === user.id && !paused) {
          paused = true;
          // A separate writer commits between the snapshot read and actor lock.
          await collection('user_account').updateOne(
            { _id: id },
            { $set: { is_deactivated: true } },
          );
        }
        return lock(id);
      };
      try {
        if (operation === 'move') {
          await api('post', `projects/${project.id}/tabs/move`)
            .send({
              item: { type: 'board', id: items[0].id },
              before: null,
              expectedRevision: revision,
            })
            .expect(404);
        } else {
          await create(
            operation === 'replay' ? original : { name: 'Late', creationKey: key() },
          ).expect(404);
        }
        assert.equal(paused, true);
      } finally {
        Project.qm.lockAccount = lock;
        await collection('user_account').updateOne(
          { _id: user.id },
          { $set: { is_deactivated: false } },
        );
      }
      assert.deepEqual(await tabs(), { items, revision });
    });
  });

  it('keeps concurrent unkeyed appends distinct even with the same event requestId', async () => {
    const { project, create, tabs } = await setup();
    const payload = { name: 'Same title', position: 100, requestId: 'legacy' };
    await Promise.all([create(payload).expect(200), create(payload).expect(200)]);
    const boards = await Board.qm.getByProjectId(project.id);
    assert.equal(boards.length, 2);
    assert.ok(boards[0].position < boards[1].position);
    const { items, revision } = await tabs();
    assert.equal(revision, 2);
    assert.deepEqual(
      items.map(({ id }) => id),
      boards.map(({ id }) => id),
    );
  });

  it('serializes the first board with project deletion without an orphan or false success', async () => {
    const { user, project, create, api } = await setup();
    await capture(async (events) => {
      const [added, deleted] = await Promise.all([
        create({ position: 100, name: 'First' }),
        api('delete', `projects/${project.id}`),
      ]);
      const boards = await Board.qm.getByProjectId(project.id);
      const exists = !!(await Project.qm.getOneById(project.id));
      if (deleted.status === 200) {
        assert.ok([403, 404].includes(added.status));
        assert.equal(exists, false);
        assert.deepEqual(boards, []);
        assert.deepEqual(events, []);
      } else {
        assert.equal(deleted.status, 422);
        assert.equal(added.status, 200);
        assert.equal(exists, true);
        assert.deepEqual(
          boards.map(({ id }) => id),
          [added.body.item.id],
        );
        assert.ok(
          events.some(({ event, room }) => event === 'boardCreate' && room === `user:${user.id}`),
        );
      }
    });
  });

  it('refuses expired keys, deleted results and replay by a former manager without restoring access', async () => {
    const { project, create, api, tabs } = await setup();
    const payload = { name: 'Results', position: 100, creationKey: key() };
    await create({
      ...payload,
      creationKey: key(Date.now() - 25 * 3600000),
    }).expect([400, 409]);
    const { body } = await create(payload).expect(200);
    await api('delete', `boards/${body.item.id}`).expect(200);
    await create(payload).expect([404, 409]);
    assert.deepEqual(await tabs(), { items: [], revision: 2 });
    const other = await account('Former manager', User.Roles.PROJECT_OWNER);
    const second = await client(other);
    const manager = await ProjectManager.qm.createOne({
      projectId: project.id,
      userId: other.id,
    });
    const created = await create(payload, second).expect(200);
    await ProjectManager.qm.deleteOne(manager.id);
    await create(payload, second).expect(404);
    assert.deepEqual(
      (await tabs()).items.map(({ id }) => id),
      [created.body.item.id],
    );
  });

  it('keeps legacy insertion and move positions consistent with mixed tabs and scopes updates', async () => {
    const { project, user, create, api, tabs } = await setup();
    const add = async (position) =>
      (await create({ position, name: 'Board' }).expect(200)).body.item;
    const first = await add(100);
    const discovery = await execute(user, null, 'create', {
      projectId: project.id,
      title: 'Brief',
    });
    const last = await add(100.125);
    assert.deepEqual(
      (await tabs()).items.map(({ id }) => id),
      [first.id, discovery.id, last.id],
    );
    const viewer = await account('First board only');
    await BoardMembership.qm.createOne({
      boardId: first.id,
      projectId: project.id,
      userId: viewer.id,
      role: BoardMembership.Roles.VIEWER,
    });
    await capture(async (events) => {
      const middle = await add(100.0625);
      const projection = async () => {
        const boards = await Board.qm.getByProjectId(project.id);
        assert.equal(new Set(boards.map(({ position }) => position)).size, boards.length);
        const { items } = await tabs();
        const ids = boards.map(({ id }) => id);
        assert.deepEqual(
          items.filter(({ type }) => type === 'board').map(({ id }) => id),
          ids,
        );
        return ids;
      };
      assert.deepEqual(await projection(), [first.id, middle.id, last.id]);
      assert.ok(
        events.some(({ event, data }) => event === 'boardUpdate' && data.item.id === last.id),
      );
      await api('patch', `boards/${last.id}`).send({ position: 50, name: 'Moved' }).expect(200);
      assert.deepEqual(await projection(), [last.id, first.id, middle.id]);
      assert.equal((await tabs()).items[0].name, 'Moved');
      assert.ok(events.some(({ event }) => event === 'projectTabsUpdate'));
      assert.ok(!events.some(({ room }) => room === `user:${viewer.id}`));
    });
  });

  it('does not publish rolled-back sibling positions on a refused legacy move', async () => {
    const { project, api, create, tabs } = await setup();
    await create({ name: 'A', position: 100 }).expect(200);
    await create({ name: 'B', position: 100.125 }).expect(200);
    const { body } = await create({ name: 'C', position: 200 }).expect(200);
    const before = await tabs();
    const boards = await Board.qm.getByProjectId(project.id);
    await capture(async (events) => {
      const original = Board.updateOne;
      Board.updateOne = function refuseMove(criteria) {
        if (criteria.id === body.item.id) {
          throw Object.assign(new Error('Abort after sibling reposition'), {
            status: 409,
          });
        }
        return original.call(this, criteria);
      };
      try {
        await api('patch', `boards/${body.item.id}`).send({ position: 100.0625 }).expect(409);
      } finally {
        Board.updateOne = original;
      }
      assert.deepEqual(events, []);
    });
    assert.deepEqual(await Board.qm.getByProjectId(project.id), boards);
    assert.deepEqual(await tabs(), before);
  });

  it('rolls back sibling positions, revision and receipt with no events on failed creation', async () => {
    const { project, create, tabs } = await setup();
    await create({ name: 'A', position: 100 }).expect(200);
    await create({ name: 'B', position: 100.125 }).expect(200);
    const before = await tabs();
    const boards = await Board.qm.getByProjectId(project.id);
    const payload = { name: 'C', position: 100.0625, creationKey: key() };
    await capture(async (events) => {
      const original = List.createEach;
      List.createEach = () => {
        throw Object.assign(new Error('Abort after placement'), {
          status: 409,
        });
      };
      try {
        await create(payload).expect(409);
      } finally {
        List.createEach = original;
      }
      assert.deepEqual(events, []);
    });
    assert.deepEqual(await Board.qm.getByProjectId(project.id), boards);
    assert.deepEqual(await tabs(), before);
    await create(payload).expect(200);
    assert.equal((await tabs()).revision, before.revision + 1);
  });
});
