/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { collection, sessionOptions, transaction } = require('../../../../db/mongo');

const defaultFind = (criteria) => Project.find(criteria).sort('id');

/* Query methods */

const createOne = (values, { user } = {}) =>
  transaction(async () => {
    let project = await Project.create({ ...values }).fetch();

    const projectManager = await ProjectManager.create({
      projectId: project.id,
      userId: user.id,
    }).fetch();

    if (values.type === Project.Types.PRIVATE) {
      project = await Project.updateOne(project.id).set({
        ownerProjectManagerId: projectManager.id,
      });
    }

    return { project, projectManager };
  });

const getByIds = (ids) => defaultFind(ids);

const getShared = ({ exceptIdOrIds } = {}) => {
  const criteria = {
    ownerProjectManagerId: null,
  };

  if (exceptIdOrIds) {
    criteria.id = {
      '!=': exceptIdOrIds,
    };
  }

  return defaultFind(criteria);
};

const getOneById = (id) => Project.findOne(id);

const updateOne = (criteria, values) => Project.updateOne(criteria).set({ ...values });

// Creation writes this same project document. A conflicting commit retries the
// transaction; an existing Discovery aborts the delete, including owner cascades.
const guardDelete = (destroy) =>
  transaction(async () => {
    const deleted = await destroy();
    const ids = [].concat(deleted || []).map(({ id }) => id);
    if (
      ids.length &&
      (await collection('discovery').findOne(
        { projectId: { $in: ids } },
        { ...sessionOptions(), projection: { _id: 1 } },
      ))
    ) {
      throw new Error('mustNotHaveDiscoveries');
    }
    return deleted;
  });

// eslint-disable-next-line no-underscore-dangle
const delete_ = (criteria) => guardDelete(() => Project.destroy(criteria).fetch());

const deleteOne = (criteria) => guardDelete(() => Project.destroyOne(criteria));

module.exports = {
  createOne,
  getByIds,
  getShared,
  getOneById,
  updateOne,
  deleteOne,
  delete: delete_,
};
