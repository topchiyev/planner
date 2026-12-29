/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { visibleNotifications } = require('../../../utils/workspace-access');

module.exports = {
  inputs: {
    user: {
      type: 'ref',
      required: true,
    },
    // TODO: add actorUser as well?
    request: {
      type: 'ref',
    },
  },

  async fn(inputs) {
    const visible = await visibleNotifications(
      inputs.user,
      await Notification.qm.getUnreadByUserId(inputs.user.id),
    );
    const notifications = await Notification.qm.update(
      {
        id: visible.map(({ id }) => id),
        userId: inputs.user.id,
        isRead: false,
      },
      {
        isRead: true,
      },
    );

    const webhooks = await Webhook.qm.getAll();

    notifications.forEach((notification) => {
      sails.sockets.broadcast(
        `user:${notification.userId}`,
        'notificationUpdate',
        {
          item: notification,
        },
        inputs.request,
      );

      // TODO: with prevData?
      sails.helpers.utils.sendWebhooks.with({
        webhooks,
        event: Webhook.Events.NOTIFICATION_UPDATE,
        buildData: () => ({
          item: notification,
        }),
        user: inputs.user,
      });
    });

    return notifications;
  },
};
