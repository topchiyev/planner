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
    const trashList = await List.qm.getOneTrashByBoardId(inputs.board.id);

    const { list, cards } = await transaction(async () => {
      const removed = await List.qm.deleteOne({ id: inputs.record.id, boardId: inputs.board.id });
      if (!removed) return { list: null };
      const result = await Card.qm.update(
        { listId: removed.id, boardId: inputs.board.id },
        { listId: trashList.id, position: null, listChangedAt: new Date().toISOString() },
      );
      return { list: removed, cards: result.cards };
    });

    if (list) {
      await invalidate(sails.helpers.utils.mapRecords(cards), inputs.board);
      sails.sockets.broadcast(
        `board:${list.boardId}`,
        'listDelete',
        {
          item: list,
          included: {
            cards,
          },
        },
        inputs.request,
      );

      const webhooks = await Webhook.qm.getAll();

      sails.helpers.utils.sendWebhooks.with({
        webhooks,
        event: Webhook.Events.LIST_DELETE,
        buildData: () => ({
          item: list,
          included: {
            projects: [inputs.project],
            boards: [inputs.board],
          },
        }),
        user: inputs.actorUser,
      });
    }

    return { list, cards };
  },
};
