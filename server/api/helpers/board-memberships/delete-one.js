/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { v4: uuid } = require('uuid');
const { transaction } = require('../../../db/mongo');
const { hasFullProjectRead, leaveBoardRooms } = require('../../../utils/workspace-access');

module.exports = {
  inputs: {
    record: {
      type: 'ref',
      required: true,
    },
    user: {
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
    actorUser: {
      type: 'ref',
      required: true,
    },
    request: {
      type: 'ref',
    },
  },

  async fn(inputs) {
    const boardMembership = await transaction(async () => {
      const removed = await BoardMembership.qm.deleteOne(inputs.record.id);
      if (!removed) return removed;

      const { boardId, userId } = removed;
      await BoardSubscription.qm.delete({ boardId, userId });
      const cardIds = await sails.helpers.boards.getCardIds(boardId);
      await CardSubscription.qm.delete({ cardId: cardIds, userId });
      await CardMembership.qm.delete({ cardId: cardIds, userId });

      const taskLists = await TaskList.qm.getByCardIds(cardIds);
      const taskListIds = sails.helpers.utils.mapRecords(taskLists);
      await Task.qm.update(
        { taskListId: taskListIds, assigneeUserId: userId },
        { assigneeUserId: null },
      );
      return removed;
    });

    if (boardMembership) {
      const reader = await User.qm.getOneById(boardMembership.userId, { withDeactivated: false });
      if (!reader || !(await hasFullProjectRead(reader, inputs.project))) {
        await leaveBoardRooms(boardMembership.userId, [boardMembership.boardId]);
      }
      sails.sockets.broadcast(`user:${boardMembership.userId}`, 'discoveryUpdate', {});

      sails.sockets.broadcast(
        `user:${boardMembership.userId}`,
        'boardMembershipDelete',
        {
          item: boardMembership,
        },
        inputs.request,
      );

      const tempRoom = uuid();

      sails.sockets.addRoomMembersToRooms(`board:${boardMembership.boardId}`, tempRoom, () => {
        sails.sockets.removeRoomMembersFromRooms(`user:${boardMembership.userId}`, tempRoom, () => {
          sails.sockets.broadcast(
            tempRoom,
            'boardMembershipDelete',
            {
              item: boardMembership,
            },
            inputs.request,
          );

          sails.sockets.removeRoomMembersFromRooms(tempRoom, tempRoom);
        });
      });

      const webhooks = await Webhook.qm.getAll();

      sails.helpers.utils.sendWebhooks.with({
        webhooks,
        event: Webhook.Events.BOARD_MEMBERSHIP_DELETE,
        buildData: () => ({
          item: boardMembership,
          included: {
            users: [sails.helpers.users.presentOne(inputs.user)],
            projects: [inputs.project],
            boards: [inputs.board],
          },
        }),
        user: inputs.actorUser,
      });
    }

    return boardMembership;
  },
};
