/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { transaction } = require('../../../db/mongo');

module.exports = {
  inputs: {
    values: { type: 'ref', required: true },
    actorUser: { type: 'ref', required: true },
    request: { type: 'ref' },
  },
  exits: {
    projectNotFound: {},
    userNotFound: {},
    userInValuesMustBeAdminOrProjectOwner: {},
    userAlreadyProjectManager: {},
  },

  async fn({ values, actorUser, request }) {
    const projectId = values.project.id;
    let grant;
    try {
      grant = await transaction(async () => {
        const actor = await Project.qm.lockAccount(actorUser.id);
        if (!(await Project.qm.lockRoster(projectId, actor))) throw new Error('projectNotFound');
        const user = await Project.qm.lockAccount(values.user.id);
        if (!user) throw new Error('userNotFound');
        if (!sails.helpers.users.isAdminOrProjectOwner(user)) throw new Error('ineligible');
        const projectManager = await ProjectManager.qm.createOne({ projectId, userId: user.id });
        return { projectManager, user };
      });
    } catch (error) {
      if (error.code === 'E_UNIQUE') throw 'userAlreadyProjectManager';
      if (error.message === 'projectNotFound') throw 'projectNotFound';
      if (error.message === 'userNotFound') throw 'userNotFound';
      if (error.message === 'ineligible') throw 'userInValuesMustBeAdminOrProjectOwner';
      throw error;
    }
    await sails.helpers.projectManagers.publishCreation.with({
      ...grant,
      project: values.project,
      actorUser,
      request,
    });
    return grant.projectManager;
  },
};
