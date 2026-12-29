const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const request = require('supertest');
const { collection, generateIds, sessionOptions, transaction } = require('../../../db/mongo');
const tabs = require('../../../project-tabs');

const account = async (role = User.Roles.BOARD_USER) => {
  const user = await User.qm.createOne({
    email: `${randomUUID()}@example.test`,
    name: 'Test',
    role,
  });
  const { token } = sails.helpers.utils.createJwtToken(user.id, new Date(), 3600);
  await Session.qm.createOne({ userId: user.id, accessToken: token, remoteAddress: '127.0.0.1' });
  return { id: user.id, auth: `Bearer ${token}` };
};

const setup = async () => {
  const manager = await account(User.Roles.PROJECT_OWNER);
  const {
    project: { id },
    projectManager,
  } = await Project.qm.createOne({ name: 'Test' }, { user: manager });
  const api = request(sails.hooks.http.app);
  const path = `/api/projects/${id}/tabs`;
  const get = (user = manager) => api.get(path).set('Authorization', user.auth);
  const move = (item, before, expectedRevision, user = manager) =>
    api
      .post(`${path}/move`)
      .set('Authorization', user.auth)
      .send({ item, before, expectedRevision });
  return { id, manager, projectManager, api, path, get, move };
};

// Model the two callers' insert + place transactions without relying on either
// controller or calling production creation hooks a second time.
const add = async (projectId, userId, type, position, name = 'Registration') => {
  const [id] = await generateIds(1);
  const item = { type, id, name };
  const row =
    type === 'board'
      ? { _id: id, project_id: projectId, name, position }
      : { _id: id, projectId, title: name, revision: 7, status: 'archived', objective: 'private' };
  await transaction(async () => {
    await collection(type).insertOne(row, sessionOptions());
    await tabs.place(projectId, item, { position, userId });
  });
  return item;
};

const join = async (projectId, item, user) => {
  if (item.type === 'board') {
    await BoardMembership.qm.createOne({
      projectId,
      boardId: item.id,
      userId: user.id,
      role: BoardMembership.Roles.VIEWER,
    });
  } else {
    const [id] = await generateIds(1);
    await collection('discovery_member').insertOne({
      _id: id,
      projectId,
      discoveryId: item.id,
      userId: user.id,
    });
  }
};

const key = ({ type, id }) => ({ type, id });
const capture = async (work) => {
  const original = sails.sockets.broadcast;
  const events = [];
  sails.sockets.broadcast = (room, event, data) => {
    if (['projectTabsUpdate', 'boardUpdate'].includes(event)) events.push({ room, event, data });
  };
  try {
    await work();
  } finally {
    sails.sockets.broadcast = original;
  }
  return events;
};

describe('Project tabs', function suite() {
  this.timeout(30000);

  it('distinguishes empty from unavailable and requires a browser session', async () => {
    const { get, manager, api, path } = await setup();
    const admin = await account(User.Roles.ADMIN);
    assert.deepEqual((await get().expect(200)).body, { items: [], revision: 0 });
    assert.deepEqual((await get(admin).expect(200)).body, { items: [] });
    await get(await account(User.Roles.PROJECT_OWNER)).expect(404);
    const apiKey = randomUUID();
    await User.qm.updateOne(manager.id, { apiKeyHash: sails.helpers.utils.hash(apiKey) });
    await api.get(path).set('X-Api-Key', apiKey).expect(404);
    await api.post(`${path}/move`).set('X-Api-Key', apiKey).send({}).expect(404);
  });

  it('filters actual memberships without gaps or internal data on boardless and mixed projects', async () => {
    const { id, manager, get, move } = await setup();
    const reader = await account();
    const boardReader = await account();
    const admin = await account(User.Roles.ADMIN);
    const discovery = await add(id, manager.id, 'discovery');
    await join(id, discovery, reader);
    assert.deepEqual((await get(reader).expect(200)).body, { items: [discovery] });
    const hidden = await add(id, manager.id, 'discovery', undefined, 'Invisible');
    const board = await add(id, manager.id, 'board', 100);
    await join(id, board, boardReader);
    assert.deepEqual((await get(boardReader).expect(200)).body, { items: [board] });
    await join(id, board, reader);
    assert.deepEqual((await get(reader).expect(200)).body, { items: [discovery, board] });
    assert.deepEqual((await get(admin).expect(200)).body, { items: [discovery, hidden, board] });
    assert.deepEqual((await get().expect(200)).body, {
      items: [discovery, hidden, board],
      revision: 3,
    });
    await move(key(board), null, 3, admin).expect(404);
    await move(key(board), null, 1, reader).expect(404);
    await collection('discovery_member').deleteOne({
      discoveryId: discovery.id,
      userId: reader.id,
    });
    assert.deepEqual((await get(reader).expect(200)).body, { items: [board] });
    await BoardMembership.destroy({ userId: reader.id });
    await get(reader).expect(404);
  });

  it('reads past index page boundaries and uses typed identity, even with overlapping IDs', async () => {
    const { id, manager, get, move } = await setup();
    const board = await add(id, manager.id, 'board', 100);
    const ids = [board.id, ...(await generateIds(205))];
    await collection('discovery').insertMany(
      ids.map((value, i) => ({
        _id: value,
        projectId: id,
        title: 'Same',
        navigation_rank: (i + 2) * 65536,
        revision: 7,
      })),
    );
    const items = ids.map((value) => ({ type: 'discovery', id: value, name: 'Same' }));
    assert.deepEqual((await get().expect(200)).body.items, [board, ...items]);
    await move(key(items[0]), key(board), 1).expect(200);
    assert.deepEqual((await get().expect(200)).body.items, [items[0], board, ...items.slice(1)]);
  });

  it('places by board neighbors, rebalances tight ranks and changes neither content nor revision', async () => {
    const { id, manager, get, move } = await setup();
    const last = await add(id, manager.id, 'board', 200);
    const discovery = await add(id, manager.id, 'discovery');
    const first = await add(id, manager.id, 'board', 100);
    assert.deepEqual((await get().expect(200)).body.items, [first, last, discovery]);
    await collection('board').updateOne({ _id: first.id }, { $set: { navigation_rank: 1 } });
    await collection('board').updateOne({ _id: last.id }, { $set: { navigation_rank: 2 } });
    const moved = await move(key(discovery), key(last), 3).expect(200);
    assert.deepEqual(moved.body, { items: [first, discovery, last], revision: 4 });
    const row = await collection('discovery').findOne({ _id: discovery.id });
    assert.deepEqual(row, {
      _id: discovery.id,
      projectId: id,
      title: discovery.name,
      revision: 7,
      status: 'archived',
      objective: 'private',
      navigation_rank: 131072,
    });
    await collection('discovery').updateOne(
      { _id: discovery.id },
      { $set: { title: 'Renamed' }, $inc: { revision: 1 } },
    );
    assert.deepEqual((await get().expect(200)).body, {
      items: [first, { ...discovery, name: 'Renamed' }, last],
      revision: 4,
    });
  });

  it('notifies only the moved item audience and projects board-only positions after commit', async () => {
    const { id, manager, get, move } = await setup();
    const reader = await account();
    const other = await account();
    const first = await add(id, manager.id, 'board', 100);
    const last = await add(id, manager.id, 'board', 200);
    const discovery = await add(id, manager.id, 'discovery');
    await join(id, discovery, reader);
    await join(id, first, other);
    const events = await capture(() => move(key(discovery), key(last), 3).expect(200));
    assert.deepEqual(
      events.filter(({ room }) => room === `user:${reader.id}`),
      [{ room: `user:${reader.id}`, event: 'projectTabsUpdate', data: { projectId: id } }],
    );
    assert.ok(!events.some(({ room }) => room === `user:${other.id}`));
    const changes = await capture(() => move(key(first), null, 4).expect(200));
    assert.ok(!changes.some(({ room }) => room === `user:${reader.id}`));
    const boards = await Board.qm.getByProjectId(id);
    assert.deepEqual(
      boards.map((board) => board.id),
      [last.id, first.id],
    );
    assert.deepEqual(
      changes.filter(({ room }) => room === `user:${other.id}`),
      [
        { room: `user:${other.id}`, event: 'projectTabsUpdate', data: { projectId: id } },
        {
          room: `user:${other.id}`,
          event: 'boardUpdate',
          data: { item: { id: first.id, position: boards[1].position } },
        },
      ],
    );
    assert.deepEqual((await get().expect(200)).body, {
      items: [discovery, last, first],
      revision: 5,
    });
  });

  it('rejects invalid keys, foreign items, stale retries and lost manager access without events', async () => {
    const { id, manager, projectManager, get, move } = await setup();
    const other = await setup();
    const foreign = await add(other.id, other.manager.id, 'board', 10);
    const board = await add(id, manager.id, 'board', 10);
    const discovery = await add(id, manager.id, 'discovery');
    await move(key(board), null, 2).expect(200);
    const events = await capture(async () => {
      await move(key(board), null, 2).expect(409);
      await move({ type: 'board', id: { $ne: null } }, null, 3).expect(400);
      await move(key(board), undefined, 3).expect(400);
      await move(key(board), key(foreign), 3).expect(404);
      await move(key(foreign), null, 3).expect(404);
      await move(key(board), null, 3).expect(200);
      assert.deepEqual((await get().expect(200)).body, { items: [discovery, board], revision: 3 });
      await join(id, board, manager);
      await ProjectManager.destroyOne(projectManager.id);
      await move(key(board), key(discovery), 3).expect(404);
      assert.deepEqual((await get().expect(200)).body, { items: [board] });
    });
    assert.deepEqual(events, []);
  });

  it('rolls back failed placements and refuses to touch a deleted project', async () => {
    const { id, get } = await setup();
    const outsider = await account();
    await assert.rejects(add(id, outsider.id, 'board', 100), { status: 404 });
    assert.deepEqual((await get().expect(200)).body, { items: [], revision: 0 });
    await Project.qm.deleteOne(id);
    await assert.rejects(
      transaction(() => tabs.touch(id)),
      { status: 404 },
    );
  });

  it('rebalances exhausted board positions without leaking unrelated position events', async () => {
    const { id, manager, move } = await setup();
    const first = await add(id, manager.id, 'board', 0);
    const second = await add(id, manager.id, 'board', 100);
    const reader = await account();
    await join(id, first, reader);
    const events = await capture(() => move(key(second), key(first), 2).expect(200));
    assert.deepEqual(
      events.filter(({ room }) => room === `user:${reader.id}`),
      [
        {
          room: `user:${reader.id}`,
          event: 'boardUpdate',
          data: { item: { id: first.id, position: 131072 } },
        },
      ],
    );
    const boards = await Board.qm.getByProjectId(id);
    assert.deepEqual(
      boards.map(({ id: boardId }) => boardId),
      [second.id, first.id],
    );
    assert.ok(boards.every((board) => !Object.hasOwn(board, 'navigation_rank')));
    assert.ok(!Object.hasOwn(await Project.qm.getOneById(id), 'tabs_revision'));
  });

  it('serializes competing appends, moves and a simultaneous removal', async () => {
    const { id, manager, get, move } = await setup();
    const first = await add(id, manager.id, 'board', 10);
    const [a, b] = await Promise.all([
      add(id, manager.id, 'discovery'),
      add(id, manager.id, 'discovery'),
    ]);
    const results = await Promise.all([move(key(a), key(first), 3), move(key(b), key(first), 3)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
    const { body } = results.find(({ status }) => status === 200);
    assert.deepEqual((await get().expect(200)).body, body);
    const [result] = await Promise.all([
      move(key(first), key(body.items[0]), 4),
      transaction(async () => {
        await tabs.touch(id);
        await collection('discovery').deleteOne({ _id: body.items[0].id }, sessionOptions());
      }),
    ]);
    assert.ok([200, 409].includes(result.status));
    assert.deepEqual((await get().expect(200)).body, {
      items: [first, body.items[2]],
      revision: result.status === 200 ? 6 : 5,
    });
  });
});
