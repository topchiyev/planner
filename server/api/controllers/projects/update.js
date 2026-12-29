/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

/**
 * @swagger
 * /projects/{id}:
 *   patch:
 *     summary: Update project
 *     description: Managers can edit project settings. Administrators and managers may hide projects. Administrators, managers and board members may change their own favorite. Supply at least one field. Retired visibility or ownership fields, even null, reject the entire patch with 400; reload or upgrade the client.
 *     tags:
 *       - Projects
 *     operationId: updateProject
 *     parameters:
 *       - name: id
 *         in: path
 *         required: true
 *         description: ID of the project to update
 *         schema:
 *           type: string
 *           example: "1357158568008091264"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               backgroundImageId:
 *                 type: string
 *                 nullable: true
 *                 description: ID of the background image used as background
 *                 example: "1357158568008091266"
 *               name:
 *                 type: string
 *                 maxLength: 128
 *                 description: Name/title of the project
 *                 example: Development Project
 *               description:
 *                 type: string
 *                 maxLength: 1024
 *                 nullable: true
 *                 description: Detailed description of the project
 *                 example: A project for developing new features...
 *               backgroundType:
 *                 type: string
 *                 enum: [gradient, image]
 *                 nullable: true
 *                 description: Type of background for the project
 *                 example: gradient
 *               backgroundGradient:
 *                 type: string
 *                 enum: [old-lime, ocean-dive, tzepesch-style, jungle-mesh, strawberry-dust, purple-rose, sun-scream, warm-rust, sky-change, green-eyes, blue-xchange, blood-orange, sour-peel, green-ninja, algae-green, coral-reef, steel-grey, heat-waves, velvet-lounge, purple-rain, blue-steel, blueish-curve, prism-light, green-mist, red-curtain]
 *                 nullable: true
 *                 description: Gradient background for the project
 *                 example: ocean-dive
 *               isHidden:
 *                 type: boolean
 *                 description: Whether the project is hidden
 *                 example: false
 *               isFavorite:
 *                 type: boolean
 *                 description: Whether the project is marked as favorite by the current user
 *                 example: true
 *     responses:
 *       200:
 *         description: Project updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required:
 *                 - item
 *               properties:
 *                 item:
 *                   $ref: '#/components/schemas/Project'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       422:
 *         $ref: '#/components/responses/UnprocessableEntity'
 */

const { idInput } = require('../../../utils/inputs');

const Errors = {
  NOT_ENOUGH_RIGHTS: {
    notEnoughRights: 'Not enough rights',
  },
  PROJECT_NOT_FOUND: {
    projectNotFound: 'Project not found',
  },
  BACKGROUND_IMAGE_NOT_FOUND: {
    backgroundImageNotFound: 'Background image not found',
  },
  BACKGROUND_IMAGE_MUST_BE_PRESENT: {
    backgroundImageMustBePresent: 'Background image must be present',
  },
  BACKGROUND_GRADIENT_MUST_BE_PRESENT: {
    backgroundGradientMustBePresent: 'Background gradient must be present',
  },
};

module.exports = {
  inputs: {
    id: {
      ...idInput,
      required: true,
    },
  },

  exits: {
    notEnoughRights: {
      responseType: 'forbidden',
    },
    projectNotFound: {
      responseType: 'notFound',
    },
    invalidWrite: { statusCode: 400 },
    backgroundImageNotFound: {
      responseType: 'notFound',
    },
    backgroundImageMustBePresent: {
      responseType: 'unprocessableEntity',
    },
    backgroundGradientMustBePresent: {
      responseType: 'unprocessableEntity',
    },
  },

  async fn(inputs) {
    const { currentUser } = this.req;

    let project = await Project.qm.getOneById(inputs.id);

    if (!project) {
      throw Errors.PROJECT_NOT_FOUND;
    }

    const projectManager = await ProjectManager.qm.getOneByProjectIdAndUserId(
      project.id,
      currentUser.id,
    );

    const isAdmin = currentUser.role === User.Roles.ADMIN;
    if (
      !projectManager &&
      !isAdmin &&
      !(await sails.helpers.projects.getBoardMembershipsTotalByIdAndUserId(
        project.id,
        currentUser.id,
      ))
    ) {
      throw Errors.PROJECT_NOT_FOUND;
    }

    const { values, error } = sails.helpers.projects.parseWrite(this.req);
    if (error) throw { invalidWrite: error };
    if (!projectManager) {
      const allowed = isAdmin ? ['isFavorite', 'isHidden'] : ['isFavorite'];
      if (_.difference(Object.keys(values), allowed).length) throw Errors.NOT_ENOUGH_RIGHTS;
    }

    if (values.backgroundImageId) {
      const nextBackgroundImage = await BackgroundImage.qm.getOneById(values.backgroundImageId, {
        projectId: project.id,
      });

      if (!nextBackgroundImage) {
        throw Errors.BACKGROUND_IMAGE_NOT_FOUND;
      }
    }

    project = await sails.helpers.projects.updateOne
      .with({
        record: project,
        values,
        actorUser: currentUser,
        request: this.req,
      })
      .intercept(
        'backgroundImageInValuesMustBePresent',
        () => Errors.BACKGROUND_IMAGE_MUST_BE_PRESENT,
      )
      .intercept(
        'backgroundGradientInValuesMustBePresent',
        () => Errors.BACKGROUND_GRADIENT_MUST_BE_PRESENT,
      );

    if (!project) {
      throw Errors.PROJECT_NOT_FOUND;
    }

    return {
      item: project,
    };
  },
};
