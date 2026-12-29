/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { transaction } = require('../../../db/mongo');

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
    actorUser: {
      type: 'ref',
      required: true,
    },
    request: {
      type: 'ref',
    },
  },

  exits: {
    mustNotBeLast: {},
  },

  async fn(inputs) {
    const projectId = inputs.project.id;
    const projectManager = await transaction(async () => {
      const actor = await Project.qm.lockAccount(inputs.actorUser.id);
      if (!(await Project.qm.lockRoster(projectId, actor))) return null;
      const record = await ProjectManager.qm.getOneById(inputs.record.id, { projectId });
      if (!record) return null;
      if (!(await sails.helpers.projects.getProjectManagersTotalById(projectId, record.id))) {
        return false;
      }
      return ProjectManager.qm.deleteOne(record.id);
    });
    if (projectManager === false) throw 'mustNotBeLast';

    if (projectManager) {
      sails.sockets.broadcast(`user:${projectManager.userId}`, 'discoveryUpdate', {});
      const scoper = sails.helpers.projects.makeScoper.with({ record: inputs.project });
      const fullReaders = await scoper.getUserIdsWithFullProjectVisibility();
      if (!fullReaders.includes(projectManager.userId)) {
        const boardIds = await sails.helpers.projects.getBoardIdsById(projectManager.projectId);
        const boardMemberships = await scoper.getBoardMembershipsForWholeProject();

        const membershipBoardIds = boardMemberships.reduce((result, boardMembership) => {
          if (boardMembership.userId !== projectManager.userId) {
            return result;
          }

          result.push(boardMembership.boardId);
          return result;
        }, []);

        const missingBoardIds = _.difference(boardIds, membershipBoardIds);

        missingBoardIds.forEach((boardId) => {
          sails.sockets.removeRoomMembersFromRooms(
            `@user:${projectManager.userId}`,
            `board:${boardId}`,
          );
        });
      }

      const projectRelatedUserIds = await scoper.getProjectRelatedUserIds();

      _.union(projectRelatedUserIds, [projectManager.userId]).forEach((userId) => {
        sails.sockets.broadcast(
          `user:${userId}`,
          'projectManagerDelete',
          {
            item: projectManager,
          },
          inputs.request,
        );
      });

      const webhooks = await Webhook.qm.getAll();

      sails.helpers.utils.sendWebhooks.with({
        webhooks,
        event: Webhook.Events.PROJECT_MANAGER_DELETE,
        buildData: () => ({
          item: projectManager,
          included: {
            users: [sails.helpers.users.presentOne(inputs.user)],
            projects: [inputs.project],
          },
        }),
        user: inputs.actorUser,
      });
    }

    return projectManager;
  },
};
