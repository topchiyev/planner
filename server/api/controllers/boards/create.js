/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

/**
 * @swagger
 * /projects/{projectId}/boards:
 *   post:
 *     summary: Create board
 *     description: Creates a board within a project. Requires project manager permissions.
 *     tags:
 *       - Boards
 *     operationId: createBoard
 *     parameters:
 *       - name: projectId
 *         in: path
 *         required: true
 *         description: ID of the project to create the board in
 *         schema:
 *           type: string
 *           example: "1357158568008091264"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *             properties:
 *               position:
 *                 type: number
 *                 minimum: 0
 *                 description: Optional explicit board-only position. Omit to append after all tabs at commit time.
 *                 example: 65536
 *               name:
 *                 type: string
 *                 maxLength: 128
 *                 description: Name/title of the board
 *                 example: Development Board
 *               creationKey:
 *                 type: string
 *                 description: Optional timestampMilliseconds-randomUUID for a single submission. Retry with the identical name and position within 24 hours to return the same board without repeating side effects. Scoped to actor, project and board creation. Do not retry expired or deleted results as new submissions without reconciliation.
 *               requestId:
 *                 type: string
 *                 maxLength: 128
 *                 description: Event correlation only; does not deduplicate submissions
 *                 example: req_123456
 *     responses:
 *       200:
 *         description: Board created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required:
 *                 - item
 *                 - included
 *               properties:
 *                 item:
 *                   $ref: '#/components/schemas/Board'
 *                 included:
 *                   type: object
 *                   required:
 *                     - boardMemberships
 *                   properties:
 *                     boardMemberships:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/BoardMembership'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       409:
 *         $ref: '#/components/responses/Conflict'
 */

const { idInput } = require('../../../utils/inputs');

const Errors = {
  PROJECT_NOT_FOUND: {
    projectNotFound: 'Project not found',
  },
  FILE_UPLOAD_NOT_SUPPORTED: {
    badRequest: 'Board creation does not accept file uploads',
  },
};

module.exports = {
  inputs: {
    projectId: {
      ...idInput,
      required: true,
    },
    position: {
      type: 'number',
      min: 0,
    },
    name: {
      type: 'string',
      maxLength: 128,
      required: true,
    },
    creationKey: {
      type: 'string',
      isNotEmptyString: true,
      maxLength: 128,
    },
    requestId: {
      type: 'string',
      isNotEmptyString: true,
      maxLength: 128,
    },
  },

  exits: {
    projectNotFound: {
      responseType: 'notFound',
    },
    forbidden: { responseType: 'forbidden' },
    conflict: { responseType: 'conflict' },
    badRequest: {
      responseType: 'badRequest',
    },
  },

  async fn(inputs) {
    if (!this.req.isSocket && this.req.is('multipart/form-data')) {
      throw Errors.FILE_UPLOAD_NOT_SUPPORTED;
    }

    const { currentUser } = this.req;

    const project = await Project.qm.getOneById(inputs.projectId);

    if (!project) {
      throw Errors.PROJECT_NOT_FOUND;
    }

    const isProjectManager = await sails.helpers.users.isProjectManager(currentUser.id, project.id);

    if (!isProjectManager) {
      throw Errors.PROJECT_NOT_FOUND; // Forbidden
    }

    const values = _.pick(inputs, ['position', 'name', 'creationKey']);
    try {
      const { board, boardMembership } = await sails.helpers.boards.createOne.with({
        values: { ...values, project },
        actorUser: currentUser,
        requestId: inputs.requestId,
        request: this.req,
      });

      return {
        item: board,
        included: {
          boardMemberships: boardMembership ? [boardMembership] : [],
        },
      };
    } catch (error) {
      if (error.status === 400) throw { badRequest: 'Invalid creation key' };
      if (error.status === 403) throw { forbidden: 'Not enough rights' };
      if (error.status === 404) throw Errors.PROJECT_NOT_FOUND;
      if (error.status === 409)
        throw { conflict: 'Check the project before creating another board' };
      throw error;
    }
  },
};
