/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { invalidate } = require('../../../discovery/placement');
const tabs = require('../../../project-tabs');

module.exports = {
  inputs: {
    record: {
      type: 'ref',
      required: true,
    },
    values: {
      type: 'json',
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
    const { isSubscribed, ...values } = inputs.values;

    let board;
    if (_.isEmpty(values)) {
      board = inputs.record;
    } else {
      const scoper = sails.helpers.projects.makeScoper.with({
        record: inputs.project,
      });

      if (!_.isUndefined(values.position)) {
        const result = await Board.qm.updateWithPosition(
          { id: inputs.record.id, projectId: inputs.project.id },
          values,
          inputs.actorUser.id,
        );
        board = result.board;
        if (board) {
          await sails.helpers.boards.broadcastRepositions(scoper, result.repositions);
          await tabs.notify(board.projectId, { type: 'board', id: board.id });
        }
      } else {
        board = await Board.qm.updateOne(inputs.record.id, values);
      }

      if (!board) {
        return board;
      }

      if (board.projectId !== inputs.record.projectId) {
        await invalidate(null, inputs.record, board);
      }

      scoper.board = board;
      const boardRelatedUserIds = await scoper.getBoardRelatedUserIds();

      boardRelatedUserIds.forEach((userId) => {
        sails.sockets.broadcast(
          `user:${userId}`,
          'boardUpdate',
          {
            item: board,
          },
          inputs.request,
        );
      });

      const webhooks = await Webhook.qm.getAll();

      sails.helpers.utils.sendWebhooks.with({
        webhooks,
        event: Webhook.Events.BOARD_UPDATE,
        buildData: () => ({
          item: board,
          included: {
            projects: [inputs.project],
          },
        }),
        buildPrevData: () => ({
          item: inputs.record,
        }),
        user: inputs.actorUser,
      });
    }

    if (!_.isUndefined(isSubscribed)) {
      const wasSubscribed = await sails.helpers.users.isBoardSubscriber(
        inputs.actorUser.id,
        board.id,
      );

      if (isSubscribed !== wasSubscribed) {
        if (isSubscribed) {
          try {
            const subscription = await BoardSubscription.qm.createOne({
              boardId: board.id,
              userId: inputs.actorUser.id,
            });
            if (!subscription) return null;
          } catch (error) {
            if (error.code !== 'E_UNIQUE') {
              throw error;
            }
          }
        } else {
          await BoardSubscription.qm.deleteOne({
            boardId: board.id,
            userId: inputs.actorUser.id,
          });
        }

        sails.sockets.broadcast(
          `user:${inputs.actorUser.id}`,
          'boardUpdate',
          {
            item: {
              isSubscribed,
              id: board.id,
            },
          },
          inputs.request,
        );

        // TODO: send webhooks
      }
    }

    return board;
  },
};
