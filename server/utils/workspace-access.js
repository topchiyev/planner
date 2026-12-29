const { collection, sessionOptions } = require('../db/mongo');

const hasFullProjectRead = async (user, project, isManager) =>
  user.role === User.Roles.ADMIN ||
  (isManager ?? sails.helpers.users.isProjectManager(user.id, project.id));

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
  let additionalProjects = [];
  if (user.role === User.Roles.ADMIN) {
    additionalProjects = await Project.find({ id: { '!=': managedProjectIds } }).sort('id');
    fullProjectIds.push(...additionalProjects.map(({ id }) => id));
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
    additionalProjects,
    partialBoards,
    memberships,
    discoveryProjectIds,
  };
};

const getReadableBoardIds = async (user, ids) => {
  const criteria = ids ? { id: ids } : {};
  if (user.role !== User.Roles.ADMIN) {
    const managed = await sails.helpers.users.getManagerProjectIds(user.id);
    const memberships = ids
      ? await BoardMembership.qm.getByBoardIdsAndUserId(ids, user.id)
      : await BoardMembership.qm.getByUserId(user.id);
    criteria.or = [{ projectId: managed }, { id: memberships.map(({ boardId }) => boardId) }];
  }
  const boards = await Board.find(criteria).select(['id']);
  return boards.map(({ id }) => id);
};

// Notification data can contain historical names and comments. Both the original
// board and the current card placement must still match the reader's access.
const visibleNotifications = async (user, rows) => {
  if (!rows.length) return [];
  const boardIds = [...new Set(rows.map(({ boardId }) => boardId))];
  const cards = await Card.find({
    id: rows.map(({ cardId }) => cardId),
    boardId: await getReadableBoardIds(user, boardIds),
  }).select(['boardId']);
  const placement = new Map(cards.map(({ id, boardId }) => [id, boardId]));
  return rows.filter(({ cardId, boardId }) => placement.get(cardId) === boardId);
};

const leaveBoardRooms = async (userId, boardIds) => {
  if (!boardIds.length) return;
  await new Promise((resolve, reject) => {
    sails.sockets.removeRoomMembersFromRooms(
      `@user:${userId}`,
      boardIds.map((id) => `board:${id}`),
      (error) => (error ? reject(error) : resolve()),
    );
  });
};

module.exports = {
  hasFullProjectRead,
  hasBoardRead,
  getProjectReadScope,
  getWorkspaceReadScope,
  getReadableBoardIds,
  visibleNotifications,
  leaveBoardRooms,
};
