/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

module.exports = {
  inputs: {
    recordOrRecords: {
      type: 'ref',
      required: true,
    },
  },

  async fn(inputs) {
    let userIdOrIds;
    if (_.isPlainObject(inputs.recordOrRecords)) {
      ({
        recordOrRecords: { id: userIdOrIds },
      } = inputs);
    } else if (_.every(inputs.recordOrRecords, _.isPlainObject)) {
      userIdOrIds = sails.helpers.utils.mapRecords(inputs.recordOrRecords);
    }

    await Session.qm.delete({
      userId: userIdOrIds,
    });

    await ProjectFavorite.qm.delete({
      userId: userIdOrIds,
    });

    const boardMemberships = await BoardMembership.qm.delete({
      userId: userIdOrIds,
    });

    await Card.qm.update(
      {
        creatorUserId: userIdOrIds,
      },
      {
        creatorUserId: null,
      },
    );

    await CardSubscription.qm.delete({
      userId: userIdOrIds,
    });

    await CardMembership.qm.delete({
      userId: userIdOrIds,
    });

    await Task.qm.update(
      {
        assigneeUserId: userIdOrIds,
      },
      {
        assigneeUserId: null,
      },
    );

    await Attachment.qm.update(
      {
        creatorUserId: userIdOrIds,
      },
      {
        creatorUserId: null,
      },
    );

    await Comment.qm.update(
      {
        userId: userIdOrIds,
      },
      {
        userId: null,
      },
    );

    await Action.qm.update(
      {
        userId: userIdOrIds,
      },
      {
        userId: null,
      },
    );

    await Notification.qm.update(
      {
        creatorUserId: userIdOrIds,
      },
      {
        creatorUserId: null,
      },
    );

    await Notification.qm.delete({
      userId: userIdOrIds,
    });

    return {
      boardMemberships,
    };
  },
};
