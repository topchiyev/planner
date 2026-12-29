const { collection, sessionOptions, transaction } = require('./db/mongo');
const { isId } = require('./utils/validators');
const { getProjectReadScope } = require('./utils/workspace-access');

const GAP = 65536;
const validId = (id) => typeof id === 'string' && isId(id);
const validKey = (key) => key && ['board', 'discovery'].includes(key.type) && validId(key.id);
const isBoard = ({ type }) => type === 'board';
const byId = (a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id);
const byPosition = (a, b) => a.position - b.position || byId(a, b);

class TabsError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const check = (condition) => {
  if (!condition) throw new TabsError(404, 'Project tabs unavailable');
};

const actor = async (userId) => {
  const user = await User.findOne({ id: userId, isDeactivated: false }).select(['id', 'role']);
  check(user);
  return user;
};

const requireManager = async (projectId, userId) => {
  check(validId(userId));
  check(await Project.qm.lockAccount(userId));
  check(await sails.helpers.users.isProjectManager(userId, projectId));
};

const revisionOf = async (projectId) => {
  check(validId(projectId));
  const project = await collection('project').findOne(
    { _id: projectId },
    { ...sessionOptions(), projection: { tabs_revision: 1 } },
  );
  check(project);
  return project.tabs_revision ?? 0;
};

// Always write the common project document inside the caller's transaction.
// A concurrent create, delete, move or manager change forces a fresh snapshot.
const touch = async (projectId) => {
  const project = await collection('project').findOneAndUpdate(
    { _id: projectId },
    { $inc: { tabs_revision: 1 } },
    { ...sessionOptions(), returnDocument: 'after', projection: { tabs_revision: 1 } },
  );
  check(project);
  if (!Number.isSafeInteger(project.tabs_revision) || project.tabs_revision < 1) {
    throw new TabsError(409, 'Invalid project order revision');
  }
  return project.tabs_revision;
};

const entries = async (projectId, scope) => {
  const boards = { project_id: projectId };
  const discoveries = { projectId };
  if (scope) {
    boards._id = { $in: scope.memberships.map(({ boardId }) => boardId) };
    discoveries._id = {
      $in: await collection('discovery_member').distinct(
        'discoveryId',
        { projectId, userId: scope.userId },
        sessionOptions(),
      ),
    };
  }
  const rows = await collection('board')
    .find(boards, { ...sessionOptions(), projection: { name: 1, position: 1, navigation_rank: 1 } })
    .map(({ _id: id, name, position, navigation_rank: rank }) => ({
      type: 'board',
      id,
      name,
      position,
      rank,
    }))
    .toArray();
  const investigations = await collection('discovery')
    .find(discoveries, { ...sessionOptions(), projection: { title: 1, navigation_rank: 1 } })
    .map(({ _id: id, title: name, navigation_rank: rank }) => ({
      type: 'discovery',
      id,
      name,
      rank,
    }))
    .toArray();
  // Unranked rows (including a pending insertion) must not disturb ranked siblings.
  return rows.concat(investigations).sort((a, b) => {
    if (a.rank !== b.rank) return (a.rank ?? Infinity) - (b.rank ?? Infinity);
    if (a.type !== b.type) return isBoard(a) ? -1 : 1;
    return isBoard(a) ? byPosition(a, b) : byId(a, b);
  });
};

const present = (rows, revision) => ({
  items: rows.map(({ type, id, name }) => ({ type, id, name })),
  ...(revision === undefined ? {} : { revision }),
});

const list = (projectId, userId) =>
  transaction(async () => {
    const revision = await revisionOf(projectId);
    const user = await actor(userId);
    const { full, memberships } = await getProjectReadScope(user, { id: projectId });
    const rows = await entries(projectId, full ? null : { userId, memberships });
    check(full || rows.length);
    const manager = full && (await sails.helpers.users.isProjectManager(userId, projectId));
    return present(rows, manager ? revision : undefined);
  });

const resolve = (rows, key) => {
  const row = rows.find(({ type, id }) => type === key.type && id === key.id);
  check(row);
  return row;
};

const save = async (type, changes) => {
  if (!changes.length) return;
  const writes = changes.map(({ id, fields }) => ({
    updateOne: { filter: { _id: id }, update: { $set: fields } },
  }));
  const result = await collection(type).bulkWrite(writes, sessionOptions());
  check(result.matchedCount === writes.length);
};

// Insert between integer ranks. Re-space only on exhaustion or unseeded siblings.
const insert = async (rows, item, before) => {
  rows.splice(rows.indexOf(item), 1);
  const index = before ? rows.indexOf(before) : rows.length;
  const left = rows[index - 1]?.rank ?? 0;
  const right = rows[index]?.rank;
  const rank = right === undefined ? left + GAP : left + Math.floor((right - left) / 2);
  const rebalance =
    !Number.isSafeInteger(rank) ||
    rank <= left ||
    rows.some((row, i) => !Number.isSafeInteger(row.rank) || row.rank <= (rows[i - 1]?.rank ?? 0));
  rows.splice(index, 0, item);
  if (!rebalance) {
    await save(item.type, [{ id: item.id, fields: { navigation_rank: rank } }]);
    return;
  }
  const changes = { board: [], discovery: [] };
  rows.forEach(({ type, id }, i) => {
    changes[type].push({ id, fields: { navigation_rank: (i + 1) * GAP } });
  });
  await save('board', changes.board);
  await save('discovery', changes.discovery);
};

// Called after the legacy board position helper has resolved collisions. Insert
// before the actual next board, or after *all* tabs for a final board/Discovery.
const place = async (projectId, key, { position, userId } = {}) => {
  const revision = await touch(projectId);
  if (userId !== undefined) await requireManager(projectId, userId);
  const rows = await entries(projectId);
  const item = resolve(rows, key);
  let before;
  if (isBoard(item) && position !== undefined) {
    const boards = rows.filter(isBoard).sort(byPosition);
    before = boards[boards.indexOf(item) + 1];
  }
  await insert(rows, item, before);
  return revision;
};

const projectPositions = async (rows, item, previousIndex) => {
  const boards = rows.filter(isBoard);
  const index = boards.indexOf(item);
  if (previousIndex === index) return [];
  const left = boards[index - 1]?.position ?? 0;
  const right = boards[index + 1]?.position;
  const position = right === undefined ? left + GAP : left + (right - left) / 2;
  const changes =
    position > left && position <= 2 ** 50 && (right === undefined || position < right)
      ? [{ id: item.id, position }]
      : boards
          .map(({ id }, i) => ({ id, position: (i + 1) * GAP }))
          .filter((board, i) => board.position !== boards[i].position);
  await save(
    'board',
    changes.map(({ id, position: value }) => ({ id, fields: { position: value } })),
  );
  return changes.map(({ id }) => id);
};

// Resolve current positions and audiences in one post-commit snapshot. A large
// rebalance should not require one query per board, or union unrelated readers.
const notify = async (projectId, key, positionIds = []) => {
  const events = await transaction(async () => {
    const project = await Project.qm.getOneById(projectId);
    if (!project) return [];
    const scoper = sails.helpers.projects.makeScoper.with({ record: project });
    const full = await scoper.getUserIdsWithFullProjectVisibility();
    const pending = [];
    const enqueue = (members, event, data) => {
      _.union(full, members).forEach((id) => pending.push({ id, event, data }));
    };
    if (isBoard(key)) {
      const ids = _.union([key.id], positionIds);
      const boards = await Board.find({ projectId, id: ids }).select(['id', 'position']);
      const memberships = await BoardMembership.find({ projectId, boardId: ids }).select([
        'boardId',
        'userId',
      ]);
      const byBoard = _.groupBy(memberships, 'boardId');
      const updated = new Set(positionIds);
      boards.forEach(({ id, position }) => {
        const members = (byBoard[id] || []).map(({ userId }) => userId);
        if (id === key.id) enqueue(members, 'projectTabsUpdate', { projectId });
        if (updated.has(id)) enqueue(members, 'boardUpdate', { item: { id, position } });
      });
    } else {
      const exists = await collection('discovery').findOne(
        { _id: key.id, projectId },
        { ...sessionOptions(), projection: { _id: 1 } },
      );
      if (!exists) return [];
      const members = await collection('discovery_member').distinct(
        'userId',
        { projectId, discoveryId: key.id },
        sessionOptions(),
      );
      enqueue(members, 'projectTabsUpdate', { projectId });
    }
    const users = await User.find({
      id: _.uniq(_.map(pending, 'id')),
      isDeactivated: false,
    }).select(['id']);
    const active = new Set(users.map(({ id }) => id));
    return pending.filter(({ id }) => active.has(id));
  });
  events.forEach(({ id, event, data }) => sails.sockets.broadcast(`user:${id}`, event, data));
};

const move = async (projectId, userId, payload) => {
  const { item, before, expectedRevision } = payload || {};
  if (
    !validKey(item) ||
    (before !== null && !validKey(before)) ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0
  ) {
    throw new TabsError(400, 'Invalid project tab move');
  }
  const result = await transaction(async () => {
    const revision = await revisionOf(projectId);
    await requireManager(projectId, userId);
    if (revision !== expectedRevision) throw new TabsError(409, 'Refresh project tabs');
    const rows = await entries(projectId);
    const source = resolve(rows, item);
    const target = before && resolve(rows, before);
    const index = rows.indexOf(source);
    if (target === source || target === (rows[index + 1] ?? null)) {
      return { response: present(rows, revision) };
    }
    const next = await touch(projectId);
    const previousIndex = rows.filter(isBoard).indexOf(source);
    await insert(rows, source, target);
    const positions = await projectPositions(rows, source, previousIndex);
    return { response: present(rows, next), positions };
  });
  if (result.positions) await notify(projectId, item, result.positions);
  return result.response;
};

const action = (run) => async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    res.json(await run(req.params.id, req.currentUser.id, req.body));
  } catch (error) {
    if (error instanceof TabsError) {
      res.status(error.status).json({ status: error.status, message: error.message });
    } else {
      res.serverError(error);
    }
  }
};

module.exports = { place, touch, notify, list, move, action, requireManager };
