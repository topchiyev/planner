const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Readable } = require('node:stream');
const request = require('supertest');
// Use the browser client bundled with the server's Socket.IO installation.
const { io } = require('../../../node_modules/socket.io/client-dist/socket.io');
const { fixture, account } = require('../../helpers/discovery');
const { collection } = require('../../../db/mongo');

const session = async ({ id }) => {
  const { token } = sails.helpers.utils.createJwtToken(id, new Date(), 3600);
  await Session.qm.createOne({
    userId: id,
    accessToken: token,
    remoteAddress: '127.0.0.1',
  });
  return { authorization: `Bearer ${token}`, cookie: `accessToken=${token}` };
};

const connect = ({ authorization }) => {
  const socket = io(sails.config.custom.baseUrl, {
    transports: ['websocket'],
    reconnection: false,
    query: { __sails_io_sdk_version: '1.2.1' },
  });
  const events = [];
  socket.onAny((event, data) => events.push({ event, data }));
  const get = (url, subscribe = false) =>
    socket.timeout(5000).emitWithAck('get', {
      url,
      headers: { authorization },
      data: { subscribe },
    });
  return { socket, events, get };
};

const setup = async () => {
  const ctx = await fixture();
  const { manager, project } = ctx;
  const createBoard = async (position) =>
    (
      await Board.qm.createOne(
        { projectId: project.id, name: `Board ${position}`, position },
        { user: manager },
      )
    ).board;
  const board = await createBoard(100);
  const sibling = await createBoard(200);
  const list = await List.create({
    boardId: board.id,
    type: List.Types.ACTIVE,
    name: 'List',
    position: 100,
  }).fetch();
  const card = await Card.create({
    boardId: board.id,
    listId: list.id,
    name: 'Restricted',
    type: Card.Types.PROJECT,
    position: 100,
  }).fetch();
  return { ...ctx, board, sibling, card };
};

describe('Application workspace read scope', function suite() {
  this.timeout(30000);

  it('protects card details, notifications and files on the same session after demotion', async () => {
    const { board, card, project, manager, member, discoveryId } = await setup();
    const reader = await account('Reader', User.Roles.ADMIN);
    const auth = await session(reader);
    const actor = await session(manager);
    const partial = await session(member);
    const api = request(sails.config.custom.baseUrl);
    const notification = await Notification.create({
      userId: reader.id,
      cardId: card.id,
      boardId: board.id,
      type: Notification.Types.COMMENT_CARD,
      data: { text: 'Restricted comment' },
    }).fetch();
    const group = await CustomFieldGroup.create({
      cardId: card.id,
      name: 'Group',
      position: 100,
    }).fetch();
    const tasks = await TaskList.create({
      cardId: card.id,
      name: 'List',
      position: 100,
    }).fetch();
    const file = await Attachment.create({
      cardId: card.id,
      name: 'reference.txt',
      type: Attachment.Types.FILE,
      data: {
        uploadedFileId: '123',
        filename: 'reference.txt',
        mimeType: 'text/plain',
      },
    }).fetch();
    const download = `/attachments/${file.id}/download/reference.txt`;
    await BackgroundImage.create({
      projectId: project.id,
      uploadedFileId: '456',
      extension: 'jpg',
      size: '7',
    });
    const background = '/background-images/456/original.jpg';
    const routes = [
      background,
      `/api/projects/${project.id}`,
      `/api/boards/${board.id}/actions`,
      `/api/cards/${card.id}`,
      `/api/cards/${card.id}/actions`,
      `/api/cards/${card.id}/comments`,
      `/api/task-lists/${tasks.id}`,
      `/api/custom-field-groups/${group.id}`,
      `/api/notifications/${notification.id}`,
      `/api/discoveries/${discoveryId}`,
      download,
    ];
    const { custom } = sails.config;
    const old = custom.uploadsBasePath;
    const folder = await mkdtemp(join(tmpdir(), 'planner-read-scope-'));
    try {
      custom.uploadsBasePath = folder;
      await sails.hooks['file-manager']
        .getInstance()
        .save(`${custom.attachmentsPathSegment}/123/reference.txt`, Readable.from('Example'));
      await sails.hooks['file-manager']
        .getInstance()
        .save(`${custom.backgroundImagesPathSegment}/456/original.jpg`, Readable.from('Example'));
      const { accessTokenCookieName, httpOnlyTokenCookieName } = custom;
      try {
        custom.accessTokenCookieName = 'plannerAccessToken';
        custom.httpOnlyTokenCookieName = 'plannerHttpOnlyToken';
        await api.get(background).set(auth).expect(401);
        const mounted = auth.cookie.replace(
          'accessToken=',
          'accessToken=other; plannerAccessToken=',
        );
        await api.get(background).set('Cookie', mounted).expect(200);
      } finally {
        Object.assign(custom, { accessTokenCookieName, httpOnlyTokenCookieName });
      }
      await api.get(background).set(partial).expect(404);
      await api
        .get(background)
        .set(actor)
        .expect('Cache-Control', /no-store/)
        .expect(200);
      await collection('discovery').updateOne(
        { _id: discoveryId },
        { $set: { navigation_rank: 12345 } },
      );
      const details = await api.get(`/api/discoveries/${discoveryId}`).set(auth).expect(200);
      assert.equal(JSON.stringify(details.body).includes('navigation_rank'), false);
      await Promise.all(routes.map((route) => api.get(route).set(auth).expect(200)));
      await api
        .get(download)
        .set(auth)
        .expect('Cache-Control', /no-store/)
        .expect(200, 'Example');
      await api.get(download).set(partial).expect(404);
      await api.patch(`/api/cards/${card.id}`).set(auth).send({ name: 'Cannot edit' }).expect(404);
      await api
        .patch(`/api/users/${reader.id}`)
        .set(actor)
        .send({ role: User.Roles.PROJECT_OWNER })
        .expect(200);
      await Promise.all(routes.map((route) => api.get(route).set(auth).expect(404)));
      await api
        .patch(`/api/notifications/${notification.id}`)
        .set(auth)
        .send({ isRead: true })
        .expect(404);
      assert.deepEqual((await api.get('/api/notifications').set(auth).expect(200)).body.items, []);
      assert.deepEqual(
        (await api.post('/api/notifications/read-all').set(auth).expect(200)).body.items,
        [],
      );
      assert.equal((await Card.findOne(card.id)).name, card.name);
    } finally {
      custom.uploadsBasePath = old;
      await rm(folder, { recursive: true, force: true });
    }
  });

  it('updates two live clients, evicting only lost rooms and preserving independent access', async () => {
    const { manager, member, other, project, board, sibling, run, discoveryId } = await setup();
    const api = request(sails.hooks.http.app);
    const actor = await session(manager);
    const first = connect(await session(other));
    const second = connect(await session(member));
    const role = (value) =>
      api.patch(`/api/users/${other.id}`).set(actor).send({ role: value }).expect(200);
    const boardPath = `/api/boards/${board.id}`;
    const siblingPath = `/api/boards/${sibling.id}`;
    const projectPath = `/api/projects/${project.id}`;
    const discoveryPath = `/api/discoveries/${discoveryId}`;
    const probe = async () => {
      // Acknowledgements on the same connections drain preceding broadcasts.
      sails.sockets.broadcast(`board:${board.id}`, 'scopeProbe', {
        id: board.id,
      });
      sails.sockets.broadcast(`board:${sibling.id}`, 'scopeProbe', {
        id: sibling.id,
      });
      await Promise.all([first.get('/api/users/me'), second.get('/api/users/me')]);
      const received = (client) =>
        client.events.filter(({ event }) => event === 'scopeProbe').map(({ data }) => data.id);
      assert.deepEqual(received(second), []);
      return received(first);
    };
    try {
      const users = await Promise.all([
        first.get('/api/users/me', true),
        second.get('/api/users/me', true),
      ]);
      users.forEach(({ statusCode }) => assert.equal(statusCode, 200));
      assert.equal((await first.get(projectPath)).statusCode, 404);
      assert.deepEqual((await first.get('/api/projects')).body.items, []);
      assert.deepEqual((await second.get(projectPath)).body.item, {
        id: project.id,
        name: project.name,
      });
      assert.equal((await second.get(boardPath, true)).statusCode, 404);
      await role(User.Roles.PROJECT_OWNER);
      const grant = await api
        .post(`${projectPath}/project-managers`)
        .set(actor)
        .send({ userId: other.id })
        .expect(200);
      assert.equal((await first.get(siblingPath, true)).statusCode, 200);
      assert.ok(first.events.some(({ event }) => event === 'projectManagerCreate'));
      await role(User.Roles.ADMIN);
      await role(User.Roles.PROJECT_OWNER);
      assert.deepEqual(await probe(), [sibling.id]);
      first.events.length = 0;
      await api.delete(`/api/project-managers/${grant.body.item.id}`).set(actor).expect(200);
      assert.equal((await first.get(projectPath)).statusCode, 404);
      assert.deepEqual(await probe(), []);
      assert.ok(first.events.some(({ event }) => event === 'projectManagerDelete'));
      first.events.length = 0;
      await role(User.Roles.ADMIN);
      const index = (await first.get('/api/projects')).body;
      assert.equal(index.items.filter(({ id }) => id === project.id).length, 1);
      assert.ok(index.included.boards.some(({ id }) => id === sibling.id));
      assert.equal((await first.get(boardPath, true)).statusCode, 200);
      assert.equal((await first.get(siblingPath, true)).statusCode, 200);
      assert.equal((await first.get(discoveryPath)).statusCode, 200);
      assert.deepEqual(await probe(), [board.id, sibling.id]);
      assert.ok(
        first.events.some(
          ({ event, data }) => event === 'userUpdate' && data.item.role === User.Roles.ADMIN,
        ),
      );
      const invite = await api
        .post(`${boardPath}/board-memberships`)
        .set(actor)
        .send({ userId: other.id, role: BoardMembership.Roles.VIEWER })
        .expect(200);
      first.events.length = 0;
      await role(User.Roles.BOARD_USER);
      const partial = (await first.get('/api/projects')).body;
      assert.deepEqual(
        partial.included.boards.map(({ id }) => id),
        [board.id],
      );
      assert.equal((await first.get(discoveryPath)).statusCode, 404);
      assert.equal((await first.get(siblingPath)).statusCode, 404);
      assert.deepEqual(await probe(), [board.id]);
      assert.ok(
        first.events.some(
          ({ event, data }) => event === 'userUpdate' && data.item.role === User.Roles.BOARD_USER,
        ),
      );
      assert.ok(first.events.some(({ event }) => event === 'discoveryUpdate'));
      await run('addMember', { userId: other.id });
      assert.equal((await first.get(discoveryPath)).statusCode, 200);
      first.events.length = 0;
      await api.delete(`/api/board-memberships/${invite.body.item.id}`).set(actor).expect(200);
      assert.equal((await first.get(boardPath)).statusCode, 404);
      assert.deepEqual((await first.get(projectPath)).body.item, {
        id: project.id,
        name: project.name,
      });
      assert.deepEqual(await probe(), []);
      assert.ok(first.events.some(({ event }) => event === 'boardMembershipDelete'));
      assert.ok(
        second.events.every(
          ({ event, data }) => event === 'discoveryUpdate' && !Object.keys(data).length,
        ),
      );
      first.events.length = 0;
      await run('removeMember', { userId: other.id });
      assert.equal((await first.get(projectPath)).statusCode, 404);
      assert.deepEqual(first.events, [{ event: 'discoveryUpdate', data: {} }]);
      first.events.length = 0;
      second.events.length = 0;
      await run('settings', { title: 'After revocation' });
      await probe();
      assert.deepEqual(first.events, []);
      assert.deepEqual(second.events, [{ event: 'discoveryUpdate', data: {} }]);
    } finally {
      first.socket.close();
      second.socket.close();
    }
  });
});
