/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { transaction } = require('../../../db/mongo');
const { invalidateMember } = require('../../../discovery/placement');

// Lock both the account (against newly assigned projects) and each roster
// (against concurrent resignations). Never publish a grant on an aborted retry.
const removeAccount = (userId, actorId) =>
  transaction(async () => {
    const actor = await Project.qm.lockAccount(actorId);
    if (actor?.role !== User.Roles.ADMIN) return null;
    const deleted = await User.qm.deleteOne(userId);
    if (!deleted.user) return null;

    const projectManagers = await ProjectManager.qm.getByUserId(userId);
    const replacements = [];
    // A MongoDB session cannot execute parallel operations.
    /* eslint-disable no-restricted-syntax, no-await-in-loop */
    for (const manager of projectManagers) {
      const { projectId } = manager;
      if (!(await Project.qm.lockRoster(projectId, actor))) {
        throw new Error('replacementUnavailable');
      }
      if (!(await sails.helpers.projects.getProjectManagersTotalById(projectId, manager.id))) {
        if (actorId === userId) throw new Error('replacementUnavailable');
        const project = await Project.qm.getOneById(projectId);
        const projectManager = await ProjectManager.qm.createOne({ projectId, userId: actorId });
        replacements.push({ project, projectManager });
      }
    }
    /* eslint-enable no-restricted-syntax, no-await-in-loop */
    await ProjectManager.qm.delete({ userId });
    const related = await sails.helpers.users.deleteRelated(deleted.user);
    return { ...deleted, ...related, actor, projectManagers, replacements };
  });

module.exports = {
  inputs: {
    record: {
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
    replacementUnavailable: {},
  },

  async fn(inputs) {
    let result;
    try {
      result = await removeAccount(inputs.record.id, inputs.actorUser.id);
    } catch (error) {
      if (error.message === 'replacementUnavailable') throw 'replacementUnavailable';
      throw error;
    }
    if (!result) return null;
    const { user, uploadedFile, actor, projectManagers, boardMemberships, replacements } = result;

    if (user) {
      sails.sockets.broadcast(`user:${user.id}`, 'discoveryUpdate', {});
      sails.sockets.broadcast(`user:${user.id}`, 'logout', undefined, inputs.request);
      await new Promise((resolve) => {
        sails.sockets.leaveAll(`@user:${user.id}`, (error) => {
          if (error) sails.log.error('Account socket eviction failed', error);
          resolve();
        });
      });
      await invalidateMember(user.id);
      if (uploadedFile) {
        sails.helpers.utils.removeUnreferencedUploadedFiles(uploadedFile);
      }

      const scoper = sails.helpers.users.makeScoper(user);
      scoper.projectManagers = projectManagers;
      scoper.boardMemberships = boardMemberships;

      const privateUserRelatedUserIds = await scoper.getPrivateUserRelatedUserIds();

      privateUserRelatedUserIds.forEach((userId) => {
        sails.sockets.broadcast(
          `user:${userId}`,
          'userDelete',
          {
            // FIXME: hack
            item: sails.helpers.users.presentOne(user, {
              id: userId,
              role: User.Roles.ADMIN,
            }),
          },
          inputs.request,
        );
      });

      const publicUserRelatedUserIds = await scoper.getPublicUserRelatedUserIds();

      publicUserRelatedUserIds.forEach((userId) => {
        sails.sockets.broadcast(
          `user:${userId}`,
          'userDelete',
          {
            // FIXME: hack
            item: sails.helpers.users.presentOne(user, {
              id: userId,
            }),
          },
          inputs.request,
        );
      });

      const webhooks = await Webhook.qm.getAll();

      sails.helpers.utils.sendWebhooks.with({
        webhooks,
        event: Webhook.Events.USER_DELETE,
        buildData: () => ({
          item: sails.helpers.users.presentOne(user),
        }),
        user: inputs.actorUser,
      });

      await Promise.all(
        replacements.map((grant) =>
          sails.helpers.projectManagers.publishCreation.with({
            ...grant,
            webhooks,
            user: actor,
            actorUser: actor,
          }),
        ),
      );
    }

    return user;
  },
};
