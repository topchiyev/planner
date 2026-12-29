const assert = require('node:assert/strict');
const request = require('supertest');
const { account } = require('../../helpers/discovery');

const setup = async () => {
  const manager = await account('Manager', User.Roles.PROJECT_OWNER);
  const user = await account('Reader');
  const { project } = await Project.qm.createOne({ name: 'Scope' }, { user: manager });
  const { board } = await Board.qm.createOne(
    { projectId: project.id, name: 'Board', position: 100 },
    { user: manager },
  );
  const record = await BoardMembership.qm.createOne({
    projectId: project.id,
    boardId: board.id,
    userId: user.id,
    role: BoardMembership.Roles.VIEWER,
  });
  const list = await List.create({
    boardId: board.id,
    type: List.Types.ACTIVE,
    name: 'List',
    position: 100,
  }).fetch();
  const card = await Card.create({
    boardId: board.id,
    listId: list.id,
    name: 'Card',
    type: Card.Types.PROJECT,
    position: 100,
  }).fetch();
  const revoke = () =>
    sails.helpers.boardMemberships.deleteOne.with({
      record,
      user,
      project,
      board,
      actorUser: manager,
    });
  return { manager, project, user, board, list, card, revoke };
};

describe('Board scope for subscriptions, delivery and card history', function suite() {
  this.timeout(30000);

  it('serializes board and card subscription writes against revocation', async () => {
    const { user, board, card, revoke } = await setup();
    const boardPreference = { boardId: board.id, userId: user.id };
    const cardPreference = { cardId: card.id, userId: user.id };
    await Promise.all([
      BoardSubscription.qm.createOne(boardPreference),
      CardSubscription.qm.createOne(cardPreference),
      revoke(),
    ]);
    assert.equal(await BoardSubscription.count(boardPreference), 0);
    assert.equal(await CardSubscription.count(cardPreference), 0);
    assert.equal(await BoardSubscription.qm.createOne(boardPreference), null);
    assert.equal(await CardSubscription.qm.createOne(cardPreference), null);
  });

  it('discards stale recipients before in-app, socket or SMTP delivery', async () => {
    const { manager, project, user, board, list, card, revoke } = await setup();
    const context = { project, board, list, webhooks: [] };
    const values = {
      userId: user.id,
      creatorUser: manager,
      card,
      type: Notification.Types.COMMENT_CARD,
      data: { text: 'Confidential' },
    };
    await revoke();
    const original = sails.sockets.broadcast;
    const smtp = sails.helpers.utils.makeSmtpTransporter;
    const deliveries = [];
    sails.sockets.broadcast = (room, event) => {
      if (event === 'notificationCreate') deliveries.push(room);
    };
    sails.helpers.utils.makeSmtpTransporter = async () => {
      deliveries.push('smtp');
      return { transporter: null };
    };
    try {
      await sails.helpers.notifications.createMany.with({ ...context, arrayOfValues: [values] });
      await sails.helpers.notifications.createOne.with({ ...context, values });
      assert.deepEqual(deliveries, []);
      assert.equal(await Notification.count({ userId: user.id }), 0);
    } finally {
      sails.sockets.broadcast = original;
      sails.helpers.utils.makeSmtpTransporter = smtp;
    }
  });

  it('rechecks access when SMTP setup races membership removal', async () => {
    const { manager, project, user, board, list, card, revoke } = await setup();
    const smtp = sails.helpers.utils.makeSmtpTransporter;
    const sent = [];
    sails.helpers.utils.makeSmtpTransporter = async () => {
      await revoke();
      return { transporter: { sendMail: (mail) => sent.push(mail), close() {} } };
    };
    try {
      const notification = await sails.helpers.notifications.createOne.with({
        project,
        board,
        list,
        webhooks: [],
        values: {
          userId: user.id,
          creatorUser: manager,
          card,
          type: Notification.Types.COMMENT_CARD,
          data: { text: 'Confidential' },
        },
      });
      assert.ok(notification);
      assert.equal(await BoardMembership.count({ boardId: board.id, userId: user.id }), 0);
      assert.deepEqual(sent, []);
    } finally {
      sails.helpers.utils.makeSmtpTransporter = smtp;
    }
  });

  it('filters transferred history before pagination and author inclusion', async () => {
    const { manager, project, user, board, card } = await setup();
    const { board: source } = await Board.qm.createOne(
      { projectId: project.id, name: 'Source', position: 200 },
      { user: manager },
    );
    const visible = await Action.qm.createOne({
      boardId: board.id,
      cardId: card.id,
      userId: user.id,
      type: Action.Types.CREATE_CARD,
      data: { card: { name: card.name } },
    });
    await Action.qm.create(
      Array.from({ length: 50 }, () => ({
        boardId: source.id,
        cardId: card.id,
        userId: manager.id,
        type: Action.Types.MOVE_CARD,
        data: { fromList: { name: 'Private list' } },
      })),
    );
    const { token } = sails.helpers.utils.createJwtToken(user.id, new Date(), 3600);
    await Session.qm.createOne({ userId: user.id, accessToken: token, remoteAddress: '127.0.0.1' });
    const get = () =>
      request(sails.hooks.http.app)
        .get(`/api/cards/${card.id}/actions`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
    const { body } = await get();
    assert.deepEqual(
      body.items.map(({ id }) => id),
      [visible.id],
    );
    assert.deepEqual(
      body.included.users.map(({ id }) => id),
      [user.id],
    );
    await BoardMembership.qm.createOne({
      projectId: project.id,
      boardId: source.id,
      userId: user.id,
      role: BoardMembership.Roles.VIEWER,
    });
    assert.equal((await get()).body.items.length, 50);
  });
});
