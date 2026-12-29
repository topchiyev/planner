const assert = require('node:assert/strict');

const request = require('supertest');

describe('Notification delivery', () => {
  let context;
  let values;
  let originalMakeTransporter;

  before(async () => {
    const creatorUser = await User.qm.createOne({
      email: 'creator@notification-delivery.test',
      name: 'Creator',
      role: User.Roles.BOARD_USER,
    });
    const recipient = await User.qm.createOne({
      email: 'recipient@notification-delivery.test',
      name: 'Recipient',
      role: User.Roles.BOARD_USER,
      language: 'en-US',
    });
    const { project } = await Project.qm.createOne({ name: 'Project' }, { user: creatorUser });
    const { board } = await Board.qm.createOne(
      { projectId: project.id, name: 'Board', position: 100 },
      { user: creatorUser },
    );
    await BoardMembership.qm.createOne({
      projectId: project.id,
      boardId: board.id,
      userId: recipient.id,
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
      type: Card.Types.PROJECT,
      name: '<Card>',
      position: 100,
    }).fetch();
    context = { project, board, list, webhooks: [] };
    values = {
      userId: recipient.id,
      creatorUser,
      card,
      type: Notification.Types.ADD_MEMBER_TO_CARD,
      data: { card: { name: '<Card>' } },
    };
    originalMakeTransporter = sails.helpers.utils.makeSmtpTransporter;
  });

  afterEach(() => {
    sails.helpers.utils.makeSmtpTransporter = originalMakeTransporter;
  });

  const captureEmail = () =>
    new Promise((resolve) => {
      sails.helpers.utils.makeSmtpTransporter = async () => ({
        transporter: {
          async sendMail({ to, subject, html }) {
            resolve({ to, subject, html });
            return { messageId: 'test-delivery' };
          },
          close() {},
        },
      });
    });

  const assertEmail = ({ to, subject, html }) => {
    assert.equal(to, 'recipient@notification-delivery.test');
    assert.equal(subject, 'You Were Added to Card');
    assert.match(html, /&lt;Card&gt;/);
  };

  it('creates an in-app notification and sends SMTP email on individual delivery', async () => {
    const email = captureEmail();
    const notification = await sails.helpers.notifications.createOne.with({ ...context, values });

    assert.equal((await Notification.findOne(notification.id)).userId, values.userId);
    assertEmail(await email);
  });

  it('creates in-app notifications and sends SMTP email on batch delivery', async () => {
    const email = captureEmail();
    const [notification] = await sails.helpers.notifications.createMany.with({
      ...context,
      arrayOfValues: [values],
    });

    assert.equal((await Notification.findOne(notification.id)).userId, values.userId);
    assertEmail(await email);
  });

  it('does not expose the retired notification integration routes', async () => {
    const api = request(sails.hooks.http.app);
    await api.post('/api/users/me/notification-services').expect(404);
    await api.post(`/api/boards/${context.board.id}/notification-services`).expect(404);
    await api.post('/api/notification-services/1/test').expect(404);
  });
});
