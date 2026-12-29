/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { collection, sessionOptions, transaction } = require('../../../db/mongo');

// Snapshot reads alone would allow deletion to finish cleanup before insertion.
// As with roster changes, conflict on the referenced documents without leaving
// persistent fields or advancing the tab revision.
const lock = async (name, filter) => {
  const target = collection(name);
  const options = sessionOptions();
  const result = await target.updateOne(filter, { $set: { _favoriteLock: true } }, options);
  if (!result.matchedCount) return false;
  await target.updateOne(
    { ...filter, _favoriteLock: true },
    { $unset: { _favoriteLock: '' } },
    options,
  );
  return true;
};

const updateWithFavorite = (projectId, userId, values, isFavorite) =>
  transaction(async () => {
    const actor = await Project.qm.lockAccount(userId);
    if (!actor || !(await lock('project', { _id: projectId }))) return null;
    if (!(await sails.helpers.users.isProjectManager(userId, projectId))) {
      if (actor.role === User.Roles.ADMIN) {
        if (_.difference(Object.keys(values), ['isHidden']).length) return null;
      } else {
        if (!_.isEmpty(values)) return null;
        if (!(await lock('board_membership', { project_id: projectId, user_id: userId }))) {
          return null;
        }
      }
    }

    const project = _.isEmpty(values)
      ? await Project.qm.getOneById(projectId)
      : await Project.qm.updateOne(projectId, values);
    if (!project) return null;
    const wasFavorite = await sails.helpers.users.isProjectFavorite(userId, projectId);
    if (isFavorite !== wasFavorite) {
      if (isFavorite) await ProjectFavorite.qm.createOne({ projectId, userId });
      else await ProjectFavorite.qm.deleteOne({ projectId, userId });
    }
    return { project, favoriteChanged: isFavorite !== wasFavorite };
  });

module.exports = {
  inputs: {
    record: { type: 'ref', required: true },
    values: { type: 'json', required: true },
    actorUser: { type: 'ref', required: true },
    scoper: { type: 'ref' },
    webhooks: { type: 'ref' },
    request: { type: 'ref' },
  },

  exits: {
    backgroundImageInValuesMustBePresent: {},
    backgroundGradientInValuesMustBePresent: {},
  },

  async fn(inputs) {
    const { isFavorite, backgroundImage, ...values } = inputs.values;
    if (backgroundImage) values.backgroundImageId = backgroundImage.id;

    // A favorite or hide-only patch must not overwrite concurrent background changes.
    if (Object.keys(values).some((key) => key.startsWith('background'))) {
      const next = { ...inputs.record, ...values };
      if (next.backgroundType === Project.BackgroundTypes.GRADIENT && !next.backgroundGradient) {
        throw 'backgroundGradientInValuesMustBePresent';
      }
      if (next.backgroundType === Project.BackgroundTypes.IMAGE && !next.backgroundImageId) {
        throw 'backgroundImageInValuesMustBePresent';
      }
      if (next.backgroundType !== Project.BackgroundTypes.IMAGE) values.backgroundImageId = null;
      if (next.backgroundType !== Project.BackgroundTypes.GRADIENT) {
        values.backgroundGradient = null;
      }
    }

    let project = inputs.record;
    let favoriteChanged = false;
    if (!_.isUndefined(isFavorite)) {
      const result = await updateWithFavorite(project.id, inputs.actorUser.id, values, isFavorite);
      if (!result) return null;
      ({ project, favoriteChanged } = result);
    } else if (!_.isEmpty(values)) {
      project = await Project.qm.updateOne(inputs.record.id, values);
      if (!project) return project;
    }

    if (!_.isEmpty(values)) {
      const { scoper = sails.helpers.projects.makeScoper.with({ record: project }) } = inputs;
      const projectRelatedUserIds = await scoper.getProjectRelatedUserIds();
      if (project.name !== inputs.record.name) {
        const recipients = await scoper.getDiscoveryRelatedUserIds();
        recipients.forEach((userId) => {
          sails.sockets.broadcast(`user:${userId}`, 'discoveryUpdate', {});
        });
      }
      projectRelatedUserIds.forEach((userId) => {
        sails.sockets.broadcast(
          `user:${userId}`,
          'projectUpdate',
          { item: project },
          inputs.request,
        );
      });

      const { webhooks = await Webhook.qm.getAll() } = inputs;
      sails.helpers.utils.sendWebhooks.with({
        webhooks,
        event: Webhook.Events.PROJECT_UPDATE,
        buildData: () => ({ item: project }),
        buildPrevData: () => ({ item: inputs.record }),
        user: inputs.actorUser,
      });
    }

    if (favoriteChanged) {
      sails.sockets.broadcast(
        `user:${inputs.actorUser.id}`,
        'projectUpdate',
        { item: { isFavorite, id: project.id } },
        inputs.request,
      );
    }
    return project;
  },
};
