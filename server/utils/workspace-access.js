const hasFullProjectRead = async (user, project) =>
  (user.role === User.Roles.ADMIN && !project.ownerProjectManagerId) ||
  sails.helpers.users.isProjectManager(user.id, project.id);

const hasBoardRead = async (user, boardId, project) =>
  (await hasFullProjectRead(user, project)) ||
  !!(await BoardMembership.qm.getOneByBoardIdAndUserId(boardId, user.id));

const getProjectReadScope = async (user, project) => {
  const [full, memberships] = await Promise.all([
    hasFullProjectRead(user, project),
    BoardMembership.qm.getByProjectIdAndUserId(project.id, user.id),
  ]);
  return { full, memberships, allowed: full || memberships.length > 0 };
};

const getWorkspaceReadScope = async (user) => {
  const [managedProjectIds, memberships] = await Promise.all([
    sails.helpers.users.getManagerProjectIds(user.id),
    BoardMembership.qm.getByUserId(user.id),
  ]);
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
  return { fullProjectIds, memberOrManagedProjectIds, sharedProjects, partialBoards, memberships };
};

module.exports = { hasBoardRead, getProjectReadScope, getWorkspaceReadScope };
