const { isId } = require('../utils/validators');
const { hasFullProjectRead } = require('../utils/workspace-access');
const { collection, sessionOptions } = require('../db/mongo');
const { check } = require('./errors');

const validId = (id) => typeof id === 'string' && isId(id);
const present = (row) => {
  const { _id: id, ...value } = row;
  delete value.navigation_rank;
  return { id, ...value };
};

const scope = async (user, id) => {
  check(validId(id), 404, 'Discovery not found');
  const actor = await User.qm.getOneById(user.id, { withDeactivated: false });
  check(actor, 404, 'Discovery not found');
  const row = await collection('discovery').findOne({ _id: id }, sessionOptions());
  check(row, 404, 'Discovery not found');
  const project = await Project.qm.getOneById(row.projectId);
  check(project, 404, 'Discovery not found');
  const isManager = await sails.helpers.users.isProjectManager(user.id, project.id);
  const isMember = !!(await collection('discovery_member').findOne(
    { discoveryId: id, userId: user.id },
    sessionOptions(),
  ));
  const full = await hasFullProjectRead(actor, project, isManager);
  check(full || isMember, 404, 'Discovery not found');
  return {
    discovery: present(row),
    project,
    isMember,
    isManager,
    canInvite: isManager && sails.helpers.users.isAdminOrProjectOwner(actor),
  };
};

const summary = ({ discovery, project, isMember, isManager, canInvite }) => ({
  ...discovery,
  projectName: project.name,
  isManager,
  isMember,
  canInvite,
});

module.exports = { scope, summary, validId, present };
