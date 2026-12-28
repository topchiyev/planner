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
    list: {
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
    guard: {
      type: 'ref',
    },
  },

  async fn(inputs) {
    let card;
    if (inputs.guard) {
      const result = await transaction(async () => {
        if (!(await inputs.guard())) return {};
        const uploadedFiles = await sails.helpers.cards.deleteRelated.with({
          recordOrRecords: inputs.record,
          deferFileCleanup: true,
        });
        // The guard reads the expected placement in this transaction. A
        // concurrent card update conflicts with this deletion.
        const removed = await Card.qm.deleteOne(inputs.record.id);
        return { removed, uploadedFiles };
      });
      card = result.removed;
      if (card) sails.helpers.utils.removeUnreferencedUploadedFiles(result.uploadedFiles);
    } else {
      await sails.helpers.cards.deleteRelated(inputs.record);
      card = await Card.qm.deleteOne(inputs.record.id);
    }

    if (card) {
      await invalidate([card.id], inputs.board);
      sails.sockets.broadcast(
        `board:${card.boardId}`,
        'cardDelete',
        {
          item: card,
        },
        inputs.request,
      );

      const webhooks = await Webhook.qm.getAll();

      sails.helpers.utils.sendWebhooks.with({
        webhooks,
        event: Webhook.Events.CARD_DELETE,
        buildData: () => ({
          item: card,
          included: {
            projects: [inputs.project],
            boards: [inputs.board],
            lists: [inputs.list],
          },
        }),
        user: inputs.actorUser,
      });
    }

    return card;
  },
};
