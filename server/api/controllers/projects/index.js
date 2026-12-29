/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

/**
 * @swagger
 * components:
 *   schemas:
 *     ReadableProject:
 *       oneOf:
 *         - type: object
 *           description: Project identity for a Discovery-only reader
 *           additionalProperties: false
 *           required: [id, name]
 *           properties:
 *             id:
 *               type: string
 *             name:
 *               type: string
 *         - allOf:
 *             - $ref: '#/components/schemas/Project'
 *             - type: object
 *               properties:
 *                 isFavorite:
 *                   type: boolean
 *                   description: Whether the project is marked as favorite for the current user
 *                   example: true
 * /projects:
 *   get:
 *     summary: Get all accessible projects
 *     description: Returns all projects for administrators, managed or joined projects for others, and only id and name for Discovery-only access.
 *     tags:
 *       - Projects
 *     operationId: getProjects
 *     responses:
 *       200:
 *         description: Projects retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required:
 *                 - items
 *                 - included
 *               properties:
 *                 items:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/ReadableProject'
 *                 included:
 *                   type: object
 *                   required:
 *                     - users
 *                     - projectManagers
 *                     - backgroundImages
 *                     - baseCustomFieldGroups
 *                     - boards
 *                     - boardMemberships
 *                     - customFields
 *                   properties:
 *                     users:
 *                       type: array
 *                       description: Related users
 *                       items:
 *                         $ref: '#/components/schemas/User'
 *                     projectManagers:
 *                       type: array
 *                       description: Related project managers
 *                       items:
 *                         $ref: '#/components/schemas/ProjectManager'
 *                     backgroundImages:
 *                       type: array
 *                       description: Related background images
 *                       items:
 *                         $ref: '#/components/schemas/BackgroundImage'
 *                     baseCustomFieldGroups:
 *                       type: array
 *                       description: Related base custom field groups
 *                       items:
 *                         $ref: '#/components/schemas/BaseCustomFieldGroup'
 *                     boards:
 *                       type: array
 *                       description: Related boards
 *                       items:
 *                         $ref: '#/components/schemas/Board'
 *                     boardMemberships:
 *                       type: array
 *                       description: Related board memberships (for current user)
 *                       items:
 *                         $ref: '#/components/schemas/BoardMembership'
 *                     customFields:
 *                       type: array
 *                       description: Related custom fields
 *                       items:
 *                         $ref: '#/components/schemas/CustomField'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 */

const { getWorkspaceReadScope } = require('../../../utils/workspace-access');

module.exports = {
  async fn() {
    const { currentUser } = this.req;

    const {
      fullProjectIds,
      memberOrManagedProjectIds,
      additionalProjects,
      discoveryProjectIds = [],
      partialBoards,
      memberships: boardMemberships,
    } = await getWorkspaceReadScope(currentUser);
    const projects = [
      ...(await Project.qm.getByIds(memberOrManagedProjectIds)),
      ...additionalProjects,
    ];
    const existingProjectIds = sails.helpers.utils.mapRecords(projects);
    // Discovery-only projects have no project-level includes or board subscriptions.
    const shellIds = _.difference(discoveryProjectIds, existingProjectIds);
    const shells = shellIds.length
      ? await Project.find({ id: shellIds }).select(['id', 'name'])
      : [];
    const fullyVisibleBoards = await Board.qm.getByProjectIds(fullProjectIds);
    const boards = [...fullyVisibleBoards, ...partialBoards];

    const boardIdsSet = new Set(sails.helpers.utils.mapRecords(boards));

    const availableBoardMemberships = boardMemberships.filter(({ boardId }) =>
      boardIdsSet.has(boardId),
    );

    const projectFavorites = await ProjectFavorite.qm.getByProjectIdsAndUserId(
      existingProjectIds,
      currentUser.id,
    );

    const projectManagers = await ProjectManager.qm.getByProjectIds(existingProjectIds);

    const userIds = sails.helpers.utils.mapRecords(projectManagers, 'userId', true);
    const users = await User.qm.getByIds(userIds);

    const backgroundImages = await BackgroundImage.qm.getByProjectIds(existingProjectIds);

    const baseCustomFieldGroups = await BaseCustomFieldGroup.qm.getByProjectIds(existingProjectIds);
    const baseCustomFieldGroupsIds = sails.helpers.utils.mapRecords(baseCustomFieldGroups);

    const customFields =
      await CustomField.qm.getByBaseCustomFieldGroupIds(baseCustomFieldGroupsIds);

    const isFavoriteByProjectId = projectFavorites.reduce(
      (result, projectFavorite) => ({
        ...result,
        [projectFavorite.projectId]: true,
      }),
      {},
    );

    projects.forEach((project) => {
      // eslint-disable-next-line no-param-reassign
      project.isFavorite = isFavoriteByProjectId[project.id] || false;
    });

    return {
      items: [...projects, ...shells.map(({ id, name }) => ({ id, name }))],
      included: {
        projectManagers,
        baseCustomFieldGroups,
        boards,
        boardMemberships: availableBoardMemberships,
        customFields,
        users: sails.helpers.users.presentMany(users, currentUser),
        backgroundImages: sails.helpers.backgroundImages.presentMany(backgroundImages),
      },
    };
  },
};
