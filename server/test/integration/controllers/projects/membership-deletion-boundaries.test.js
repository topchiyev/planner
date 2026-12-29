const assert = require('node:assert/strict');
const { account, setup } = require('./fixture');

const createBoard = async (project, creator, position = 100) => {
  const { board } = await Board.qm.createOne(
    { projectId: project.id, position, name: 'Board' },
    creator,
  );
  return board;
};

// Resume the helper with exactly the records a controller would have loaded
// before a concurrent deletion committed, without depending on request timing.
const favorite = (record, actorUser, values = {}) =>
  sails.helpers.projects.updateOne.with({
    record,
    actorUser,
    values: { ...values, isFavorite: true },
  });

describe('Membership and favorite deletion boundaries', function suite() {
  this.timeout(60000);

  it('refuses an invitation validated before the invitee was deleted', async () => {
    const { creator, project } = await setup();
    const board = await createBoard(project, creator);
    const admin = await account(User.Roles.ADMIN);
    const { user } = await account(User.Roles.BOARD_USER);
    await admin.call('delete', `users/${user.id}`).expect(200);
    await assert.rejects(
      async () =>
        sails.helpers.boardMemberships.createOne.with({
          project,
          actorUser: creator.user,
          values: { board, user, role: BoardMembership.Roles.VIEWER },
        }),
      { code: 'userNotFound' },
    );
    assert.equal(await BoardMembership.count({ userId: user.id }), 0);
  });

  it('does not recreate favorites after project cleanup', async () => {
    const { creator, project, path } = await setup();
    const admin = await account(User.Roles.ADMIN);
    await creator.call('delete', path).expect(200);
    assert.equal(await favorite(project, admin.user), null);
    assert.equal(await ProjectFavorite.count({ projectId: project.id }), 0);
  });

  it('refuses the whole mixed patch after account cleanup', async () => {
    const { creator, project } = await setup();
    const admin = await account(User.Roles.ADMIN);
    await admin.call('delete', `users/${creator.user.id}`).expect(200);
    assert.equal(await favorite(project, creator.user, { name: 'Stale' }), null);
    assert.equal((await Project.qm.getOneById(project.id)).name, project.name);
    assert.equal(await ProjectFavorite.count({ projectId: project.id }), 0);
  });

  it('delivers public cleanup once to board peers but not sibling-only readers', async () => {
    const { creator, project, path } = await setup();
    const admin = await account(User.Roles.ADMIN);
    const target = await account(User.Roles.BOARD_USER);
    const peer = await account(User.Roles.BOARD_USER);
    const sibling = await account(User.Roles.BOARD_USER);
    const board = await createBoard(project, creator);
    const other = await createBoard(project, creator, 200);
    const invite = (item, { user }) =>
      creator
        .call('post', `boards/${item.id}/board-memberships`, {
          userId: user.id,
          role: BoardMembership.Roles.VIEWER,
        })
        .expect(200);
    await invite(board, target);
    await invite(board, peer);
    await invite(other, sibling);
    await target.call('patch', path, { isFavorite: true }).expect(200);
    const { broadcast } = sails.sockets;
    const events = [];
    try {
      sails.sockets.broadcast = (...args) => events.push(args);
      await admin.call('delete', `users/${target.user.id}`).expect(200);
    } finally {
      sails.sockets.broadcast = broadcast;
    }
    const received = ({ user }) =>
      events.filter(([room, event]) => room === `user:${user.id}` && event === 'userDelete');
    const messages = received(peer);
    assert.equal(messages.length, 1);
    assert.equal(messages[0][2].item.id, target.user.id);
    assert.equal(messages[0][2].item.email, undefined);
    assert.deepEqual(received(sibling), []);
    assert.equal(await ProjectFavorite.count({ userId: target.user.id }), 0);
    assert.equal(await BoardMembership.count({ userId: target.user.id }), 0);
  });
});
