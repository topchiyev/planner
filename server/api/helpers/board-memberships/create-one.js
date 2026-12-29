/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { v4: uuid } = require('uuid');

const { transaction } = require('../../../db/mongo');
const normalizeValues = require('../../../utils/normalize-values');

module.exports = {
  inputs: {
    values: {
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

  exits: {
    boardNotFound: {},
    userNotFound: {},
    userAlreadyBoardMember: {},
  },

  async fn(inputs) {
    const { values } = inputs;

    const normalizedValues = normalizeValues(
      {
        ...BoardMembership.SHARED_RULES,
        ...BoardMembership.RULES_BY_ROLE[values.role],
      },
      values,
    );

    let grant;
    try {
      grant = await transaction(async () => {
        const projectId = inputs.project.id;
        const actor = await Project.qm.lockAccount(inputs.actorUser.id);
        // Board deletion also writes the project. Recheck both the board and
        // the manager grant after acquiring that same serialization point.
        if (!(await Project.qm.lockRoster(projectId, actor))) return null;
        const board = await Board.qm.getOneById(values.board.id);
        if (board?.projectId !== projectId) return null;
        if (!(await sails.helpers.users.isProjectManager(actor.id, projectId))) return null;
        if (actor.id !== values.user.id && !sails.helpers.users.isAdminOrProjectOwner(actor)) {
          return null;
        }
        const user = await Project.qm.lockAccount(values.user.id);
        if (!user) return { user: null };
        const membership = await BoardMembership.qm.createOne({
          ...normalizedValues,
          projectId,
          boardId: board.id,
          userId: user.id,
        });
        return { membership, user };
      });
    } catch (error) {
      if (error.code === 'E_UNIQUE') {
        throw 'userAlreadyBoardMember';
      }

      throw error;
    }

    if (!grant) throw 'boardNotFound';
    if (!grant.user) throw 'userNotFound';
    const { membership: boardMembership, user } = grant;

    sails.sockets.broadcast(`user:${boardMembership.userId}`, 'discoveryUpdate', {});
    sails.sockets.broadcast(
      `user:${boardMembership.userId}`,
      'boardMembershipCreate',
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
          'boardMembershipCreate',
          {
            item: boardMembership,
            included: {
              users: [sails.helpers.users.presentOne(user, {})], // FIXME: hack
            },
          },
          inputs.request,
        );

        sails.sockets.removeRoomMembersFromRooms(tempRoom, tempRoom);
      });
    });

    const webhooks = await Webhook.qm.getAll();

    sails.helpers.utils.sendWebhooks.with({
      webhooks,
      event: Webhook.Events.BOARD_MEMBERSHIP_CREATE,
      buildData: () => ({
        item: boardMembership,
        included: {
          users: [sails.helpers.users.presentOne(user)],
          projects: [inputs.project],
          boards: [values.board],
        },
      }),
      user: inputs.actorUser,
    });

    return boardMembership;
  },
};
