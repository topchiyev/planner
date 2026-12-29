/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { collection, sessionOptions, transaction } = require('../../../../db/mongo');

const defaultFind = (criteria) => Project.find(criteria).sort('id');

// As in Discovery membership changes, take a write lock without adding any
// persistent fields to the project or the user record.
const lock = async (name, filter) => {
  const options = sessionOptions();
  if (!options.session?.inTransaction()) throw new Error('Transaction required');
  const target = collection(name);
  const result = await target.updateOne(filter, { $set: { _managementLock: true } }, options);
  if (!result.matchedCount) return false;
  await target.updateOne(filter, { $unset: { _managementLock: '' } }, options);
  return true;
};

// A new manager (including a creator or replacement) must conflict with
// concurrent deletion/deactivation of that same account.
const lockAccount = async (id) => {
  if (!(await lock('user_account', { _id: id, is_deactivated: false }))) return null;
  return User.qm.getOneById(id);
};

// Serialize roster changes with each other, child creation and project deletion.
const lockRoster = async (projectId, actor) => {
  if (!actor) return false;
  if (
    actor.role !== User.Roles.ADMIN &&
    !(await sails.helpers.users.isProjectManager(actor.id, projectId))
  ) {
    return false;
  }
  return lock('project', { _id: projectId });
};

const createOne = (values, { user, checkRole = false } = {}) =>
  transaction(async () => {
    const creator = await lockAccount(user.id);
    if (!creator || (checkRole && !sails.helpers.users.isAdminOrProjectOwner(creator))) return null;
    const project = await Project.create({ ...values }).fetch();
    const projectManager = await ProjectManager.qm.createOne({
      projectId: project.id,
      userId: creator.id,
    });
    return { project, projectManager };
  });

const getByIds = (ids) => defaultFind(ids);
const getAll = ({ exceptIdOrIds } = {}) =>
  defaultFind(exceptIdOrIds ? { id: { '!=': exceptIdOrIds } } : {});
const getOneById = (id) => Project.findOne(id);
const updateOne = (criteria, values) => Project.updateOne(criteria).set({ ...values });

// Both child creation paths write this project. A conflicting commit retries
// authorization and both emptiness checks before any cleanup can start.
const guardDelete = (destroy, managerId) =>
  transaction(async () => {
    if (managerId && !(await lockAccount(managerId))) return null;
    const deleted = await destroy();
    const ids = [].concat(deleted || []).map(({ id }) => id);
    if (!ids.length) return deleted;
    if (managerId && !(await sails.helpers.users.isProjectManager(managerId, ids[0]))) {
      throw new Error('projectNotFound');
    }
    const options = { ...sessionOptions(), projection: { _id: 1 } };
    if (await collection('board').findOne({ project_id: { $in: ids } }, options)) {
      throw new Error('mustNotHaveBoards');
    }
    if (await collection('discovery').findOne({ projectId: { $in: ids } }, options)) {
      throw new Error('mustNotHaveDiscoveries');
    }
    return deleted;
  });

const deleteOne = (criteria, managerId) =>
  guardDelete(() => Project.destroyOne(criteria), managerId);

module.exports = {
  lockAccount,
  lockRoster,
  createOne,
  getByIds,
  getAll,
  getOneById,
  updateOne,
  deleteOne,
  delete: (criteria) => guardDelete(() => Project.destroy(criteria).fetch()),
};
