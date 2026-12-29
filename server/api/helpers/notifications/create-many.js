/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const escapeHtml = require('escape-html');

const { mentionMarkupToText } = require('../../../utils/mentions');

const buildTitle = (notification, t) => {
  switch (notification.type) {
    case Notification.Types.MOVE_CARD:
      return t('Card Moved');
    case Notification.Types.COMMENT_CARD:
      return t('New Comment');
    case Notification.Types.ADD_MEMBER_TO_CARD:
      return t('You Were Added to Card');
    case Notification.Types.MENTION_IN_COMMENT:
      return t('You Were Mentioned in Comment');
    default:
      return null;
  }
};

// TODO: use templates (views) to build html
const buildEmail = (board, card, notification, actorUser, notifiableUser, t) => {
  const cardLink = `<a href="${sails.config.custom.baseUrl}/cards/${card.id}">${escapeHtml(card.name)}</a>`;
  const boardLink = `<a href="${sails.config.custom.baseUrl}/boards/${board.id}">${escapeHtml(board.name)}</a>`;

  let html;
  switch (notification.type) {
    case Notification.Types.MOVE_CARD: {
      const fromListName = sails.helpers.lists.resolveName(notification.data.fromList, t);
      const toListName = sails.helpers.lists.resolveName(notification.data.toList, t);

      html = `<p>${t(
        '%s moved %s from %s to %s on %s',
        escapeHtml(actorUser.name),
        cardLink,
        escapeHtml(fromListName),
        escapeHtml(toListName),
        boardLink,
      )}</p>`;

      break;
    }
    case Notification.Types.COMMENT_CARD:
      html = `<p>${t(
        '%s left a new comment to %s on %s',
        escapeHtml(actorUser.name),
        cardLink,
        boardLink,
      )}</p><p>${escapeHtml(mentionMarkupToText(notification.data.text))}</p>`;

      break;
    case Notification.Types.ADD_MEMBER_TO_CARD:
      html = `<p>${t(
        '%s added you to %s on %s',
        escapeHtml(actorUser.name),
        cardLink,
        boardLink,
      )}</p>`;

      break;
    case Notification.Types.MENTION_IN_COMMENT:
      html = `<p>${t(
        '%s mentioned you in %s on %s',
        escapeHtml(actorUser.name),
        cardLink,
        boardLink,
      )}</p><p>${escapeHtml(mentionMarkupToText(notification.data.text))}</p>`;

      break;
    default:
      return null; // TODO: throw error?
  }

  return {
    html,
    to: notifiableUser.email,
    subject: buildTitle(notification, t),
  };
};

const sendEmails = async (transporter, emails) => {
  await Promise.all(
    emails.map((email) =>
      sails.helpers.utils.sendEmail.with({
        ...email,
        transporter,
      }),
    ),
  );

  transporter.close();
};

// Subscriptions, mentions and assignments target board members only. A stale
// recipient list is not authority to disclose either a card or its old board.
const recipients = async (rows, boardId) => {
  const users = await User.qm.getByIds(_.uniq(rows.map((row) => row.userId)), {
    withDeactivated: false,
  });
  const cards = await Card.find({
    boardId,
    id: _.uniq(rows.map((row) => row.cardId)),
  }).select(['id']);
  const members = await BoardMembership.find({
    boardId,
    userId: users.map(({ id }) => id),
  }).select(['userId']);
  const memberIds = new Set(members.map(({ userId }) => userId));
  const cardIds = new Set(cards.map(({ id }) => id));
  const byId = new Map(users.map((user) => [user.id, user]));
  return {
    users: byId,
    rows: rows.filter(
      (row) => row.boardId === boardId && cardIds.has(row.cardId) && memberIds.has(row.userId),
    ),
  };
};

module.exports = {
  inputs: {
    arrayOfValues: {
      type: 'ref',
      required: true,
    },
    project: {
      type: 'ref',
      required: true,
    },
    board: {
      type: 'ref',
      required: true,
    },
    list: {
      type: 'ref',
      required: true,
    },
    webhooks: {
      type: 'ref',
      required: true,
    },
  },

  async fn(inputs) {
    if (!inputs.arrayOfValues.length) return [];
    const { rows } = await recipients(
      inputs.arrayOfValues.map((values) => ({
        ...values,
        boardId: values.card.boardId,
        cardId: values.card.id,
      })),
      inputs.board.id,
    );
    if (!rows.length) return [];

    const ids = await sails.helpers.utils.generateIds(rows.length);
    const valuesById = {};

    const created = await Notification.qm.create(
      rows.map((values) => {
        const id = ids.shift();

        const nextValues = {
          ...values,
          id,
          creatorUserId: values.creatorUser.id,
        };
        if (values.comment) {
          nextValues.commentId = values.comment.id;
        }
        if (values.action) {
          nextValues.actionId = values.action.id;
        }

        valuesById[id] = { ...nextValues }; // FIXME: hack
        return nextValues;
      }),
    );

    // Recheck after persistence and again after asynchronous SMTP setup.
    const { rows: notifications } = await recipients(created, inputs.board.id);
    if (!notifications.length) return [];
    notifications.forEach((notification) => {
      const values = valuesById[notification.id];

      sails.sockets.broadcast(`user:${notification.userId}`, 'notificationCreate', {
        item: notification,
        included: {
          users: [sails.helpers.users.presentOne(values.creatorUser, {})], // FIXME: hack
        },
      });

      sails.helpers.utils.sendWebhooks.with({
        webhooks: inputs.webhooks,
        event: Webhook.Events.NOTIFICATION_CREATE,
        buildData: () => ({
          item: notification,
          included: {
            projects: [inputs.project],
            boards: [inputs.board],
            lists: [inputs.list],
            cards: [values.card],
            ...(notification.commentId
              ? {
                  comments: [values.comment],
                }
              : {
                  actions: [values.action],
                }),
          },
        }),
        user: values.creatorUser,
      });
    });

    const { transporter } = await sails.helpers.utils.makeSmtpTransporter();
    if (transporter) {
      const delivery = await recipients(notifications, inputs.board.id);
      const emails = delivery.rows.map((notification) => {
        const user = delivery.users.get(notification.userId);
        const values = valuesById[notification.id];
        return buildEmail(
          inputs.board,
          values.card,
          notification,
          values.creatorUser,
          user,
          sails.helpers.utils.makeTranslator(user.language),
        );
      });
      sendEmails(transporter, emails);
    }

    return notifications;
  },
};
