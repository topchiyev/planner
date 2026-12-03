const assert = require('node:assert/strict');

const request = require('supertest');

describe('Notification delivery', () => {
  let context;
  let values;
  let originalMakeTransporter;

  before(async () => {
    const [projectId, boardId, listId, cardId] = await sails.helpers.utils.generateIds(4);
    context = {
      project: { id: projectId, name: 'Project' },
      board: { id: boardId, name: 'Board' },
      list: { id: listId, name: 'List' },
      webhooks: [],
    };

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
    values = {
      userId: recipient.id,
      creatorUser,
      card: { id: cardId, boardId, name: '<Card>' },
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
