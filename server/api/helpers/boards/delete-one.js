/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { transaction } = require('../../../db/mongo');
const { invalidate } = require('../../../discovery/placement');

module.exports = {
  inputs: {
    record: {
      type: 'ref',
      required: true,
    },
    project: {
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
    const { board, boardMemberships, cardIds, uploadedFiles } = await transaction(async () => {
      const removed = await Board.qm.deleteOne(
        { id: inputs.record.id, projectId: inputs.project.id },
        { userId: inputs.actorUser.id },
      );
      if (!removed) return {};
      const related = await sails.helpers.boards.deleteRelated.with({
        recordOrRecords: removed,
        deferFileCleanup: true,
      });
      return { board: removed, ...related };
    });

    if (board) {
      sails.helpers.utils.removeUnreferencedUploadedFiles(uploadedFiles);
      await invalidate(cardIds, board, null, boardMemberships);
      const scoper = sails.helpers.projects.makeScoper.with({
        board,
        record: inputs.project,
      });

      scoper.boardMemberships = boardMemberships;
      const boardRelatedUserIds = await scoper.getBoardRelatedUserIds();

      sails.sockets.removeRoomMembersFromRooms(`board:${board.id}`, `board:${board.id}`);

      boardRelatedUserIds.forEach((userId) => {
        sails.sockets.broadcast(
          `user:${userId}`,
          'boardDelete',
          {
            item: board,
          },
          inputs.request,
        );
      });

      const webhooks = await Webhook.qm.getAll();

      sails.helpers.utils.sendWebhooks.with({
        webhooks,
        event: Webhook.Events.BOARD_DELETE,
        buildData: () => ({
          item: board,
          included: {
            projects: [inputs.project],
          },
        }),
        user: inputs.actorUser,
      });
    }

    return board;
  },
};
