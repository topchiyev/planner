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
    deferFileCleanup: {
      type: 'boolean',
      defaultsTo: false,
    },
  },

  async fn(inputs) {
    let boardIdOrIds;
    if (_.isPlainObject(inputs.recordOrRecords)) {
      ({
        recordOrRecords: { id: boardIdOrIds },
      } = inputs);
    } else if (_.every(inputs.recordOrRecords, _.isPlainObject)) {
      boardIdOrIds = sails.helpers.utils.mapRecords(inputs.recordOrRecords);
    }

    const boardMemberships = await BoardMembership.qm.delete({
      boardId: boardIdOrIds,
    });

    await Label.qm.delete({
      boardId: boardIdOrIds,
    });

    const lists = await List.qm.delete({
      boardId: boardIdOrIds,
    });

    // Like lists.deleteRelated, but pass the deferred file cleanup through
    // to the caller so an aborted board transaction never removes files.
    const cards = await Card.qm.delete({ listId: sails.helpers.utils.mapRecords(lists) });
    const uploadedFiles = await sails.helpers.cards.deleteRelated.with({
      recordOrRecords: cards,
      deferFileCleanup: inputs.deferFileCleanup,
    });

    await Action.qm.update(
      {
        boardId: boardIdOrIds,
      },
      {
        boardId: null,
      },
    );

    return { boardMemberships, cardIds: sails.helpers.utils.mapRecords(cards), uploadedFiles };
  },
};
