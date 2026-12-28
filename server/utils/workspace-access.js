const { collection, sessionOptions } = require('../db/mongo');

const hasFullProjectRead = async (user, project) =>
  (user.role === User.Roles.ADMIN && !project.ownerProjectManagerId) ||
  sails.helpers.users.isProjectManager(user.id, project.id);

const hasBoardRead = async (user, boardId, project) =>
  (await hasFullProjectRead(user, project)) ||
  !!(await BoardMembership.qm.getOneByBoardIdAndUserId(boardId, user.id));

const getProjectReadScope = async (user, project) => {
  // A Discovery read can share a MongoDB session, where parallel commands are invalid.
  const full = await hasFullProjectRead(user, project);
  const memberships = await BoardMembership.qm.getByProjectIdAndUserId(project.id, user.id);
  // A Discovery invitation grants a project shell, never board-scoped data.
  const discoveryMember = !!(await collection('discovery_member').findOne(
    { projectId: project.id, userId: user.id },
    sessionOptions(),
  ));
  return { full, memberships, discoveryMember, allowed: full || memberships.length > 0 };
};

const getWorkspaceReadScope = async (user) => {
  const managedProjectIds = await sails.helpers.users.getManagerProjectIds(user.id);
  const memberships = await BoardMembership.qm.getByUserId(user.id);
  const fullProjectIds = [...managedProjectIds];
  let sharedProjects = [];
  if (user.role === User.Roles.ADMIN) {
    sharedProjects = await Project.qm.getShared({ exceptIdOrIds: managedProjectIds });
    fullProjectIds.push(...sharedProjects.map(({ id }) => id));
  }

  const partialBoards = await Board.qm.getByIds(
    memberships.map(({ boardId }) => boardId),
    { exceptProjectIdOrIds: fullProjectIds },
  );
  const memberOrManagedProjectIds = [
    ...new Set([...managedProjectIds, ...partialBoards.map(({ projectId }) => projectId)]),
  ];
  const discoveryProjectIds = await collection('discovery_member').distinct(
    'projectId',
    { userId: user.id },
    sessionOptions(),
  );
  return {
    fullProjectIds,
    memberOrManagedProjectIds,
    sharedProjects,
    partialBoards,
    memberships,
    discoveryProjectIds,
  };
};

module.exports = { hasBoardRead, getProjectReadScope, getWorkspaceReadScope };
