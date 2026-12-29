/* eslint-disable no-await-in-loop, no-restricted-syntax */
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { sessionOptions, transact } = require('./mongo');

const journal = 'planner_project_upgrade';
const owner = 'owner_project_manager_id';
const recovery =
  'Keep Planner stopped. Run node db/upgrade-projects.js --check from server/ and follow README recovery steps.';
const warning =
  'All active administrators, including authorized MCP sessions, gain full read access to formerly private projects, shared history and files, not private drafts or editing rights.';
class UpgradeError extends Error {}

const assertImportComplete = async (db) => {
  const guard = await db
    .collection('planner_import_guard')
    .findOne({ _id: 'main' }, sessionOptions());
  const directory = path.resolve(__dirname, '../.planner-migration');
  if (
    (guard && guard.committed !== true) ||
    (fs.existsSync(directory) &&
      !fs.statSync(path.join(directory, 'committed'), { throwIfNoEntry: false })?.isFile())
  ) {
    throw new UpgradeError(
      'Planner has an incomplete database import. Resume the migration before starting Planner.',
    );
  }
};

// Only load structural data. Keep a deterministic order both for review and for
// comparing the intended result with a fresh read after the nontransactional DDL.
const fields = {
  user_account: ['role', 'is_deactivated'],
  project: [owner, 'is_hidden', 'tabs_revision'],
  project_manager: ['project_id', 'user_id'],
  board: ['project_id', 'position', 'navigation_rank'],
  discovery: ['projectId', 'navigation_rank', 'revision'],
  board_membership: ['board_id', 'project_id', 'user_id', 'role'],
  discovery_member: ['discoveryId', 'projectId', 'userId'],
  project_favorite: ['project_id', 'user_id'],
};
const fingerprint = (db, rows) => {
  const hash = createHash('sha256').update(JSON.stringify(['project-access-v1', db.databaseName]));
  for (const [table, keys] of Object.entries(fields)) {
    hash.update(table);
    for (const row of rows[table]) {
      hash.update(
        JSON.stringify([
          row._id,
          ...keys.map((key) => (Object.hasOwn(row, key) ? [row[key]] : [])),
        ]),
      );
    }
  }
  return hash.digest('hex');
};

const readWorkspace = async (db) => {
  await assertImportComplete(db);
  const marker = await db.collection(journal).findOne({ _id: 'main' }, sessionOptions());
  const rows = {};
  for (const [table, keys] of Object.entries(fields)) {
    const projection = Object.fromEntries(keys.map((key) => [key, 1]));
    rows[table] = await db
      .collection(table)
      .find({}, { ...sessionOptions(), projection })
      .sort({ _id: 1 })
      .toArray();
  }
  return { rows, marker };
};

const validateRelationships = (rows, problem) => {
  for (const records of Object.values(rows)) {
    for (const row of records) {
      if (typeof row._id !== 'string' || !row._id) problem('invalidId');
    }
  }
  const users = new Set(rows.user_account.map((row) => row._id));
  const projects = new Map(
    rows.project.map((row) => [row._id, { managers: new Set(), items: [] }]),
  );
  for (const manager of rows.project_manager) {
    const project = projects.get(manager.project_id);
    if (!project || !users.has(manager.user_id)) problem('invalidManager');
    else if (project.managers.has(manager.user_id)) problem('duplicateManager');
    else project.managers.add(manager.user_id);
  }
  const managers = new Map(rows.project_manager.map((row) => [row._id, row.project_id]));
  for (const row of rows.project) {
    if (!projects.get(row._id).managers.size) problem('unmanagedProject');
    if (row[owner] != null && managers.get(row[owner]) !== row._id) problem('invalidOwner');
  }
  const boards = new Map();
  const discoveries = new Map();
  for (const board of rows.board) {
    boards.set(board._id, board.project_id);
    if (!projects.has(board.project_id)) problem('orphanBoard');
    else projects.get(board.project_id).items.push(board);
    if (!Number.isFinite(board.position)) problem('invalidPosition');
  }
  for (const project of projects.values()) {
    // Stable sort breaks position ties by the original Mongo _id order.
    project.items.sort((a, b) => a.position - b.position);
  }
  for (const discovery of rows.discovery) {
    discoveries.set(discovery._id, discovery.projectId);
    if (!projects.has(discovery.projectId)) problem('orphanDiscovery');
    else projects.get(discovery.projectId).items.push(discovery);
  }
  const memberships = new Set();
  const unique = (...key) => {
    const value = JSON.stringify(key);
    if (memberships.has(value)) problem('duplicateRelationship');
    memberships.add(value);
  };
  for (const member of rows.board_membership) {
    unique('board', member.board_id, member.user_id);
    if (
      !boards.has(member.board_id) ||
      boards.get(member.board_id) !== member.project_id ||
      !users.has(member.user_id)
    )
      problem('invalidBoardMember');
  }
  for (const member of rows.discovery_member) {
    unique('discovery', member.discoveryId, member.userId);
    // Deleted accounts can leave historical Discovery identities behind.
    if (
      typeof member.userId !== 'string' ||
      !member.userId ||
      !discoveries.has(member.discoveryId) ||
      discoveries.get(member.discoveryId) !== member.projectId
    )
      problem('invalidDiscoveryMember');
  }
  for (const favorite of rows.project_favorite) {
    unique('favorite', favorite.project_id, favorite.user_id);
    if (!projects.has(favorite.project_id) || !users.has(favorite.user_id))
      problem('invalidFavorite');
  }

  return projects;
};

const inspect = async (db, { startup = false } = {}) => {
  const { rows, marker } = await readWorkspace(db);
  const problems = {};
  const problem = (key) => {
    problems[key] = (problems[key] || 0) + 1;
  };
  const projects = validateRelationships(rows, problem);
  const review = startup ? null : fingerprint(db, rows);
  const writes = { project: [], board: [], discovery: [] };
  let privateProjects = 0;
  let missingRanks = 0;
  let duplicatePositions = 0;
  for (const row of rows.project) {
    const project = projects.get(row._id);
    if (row[owner] != null) privateProjects += 1;
    const revision = Object.hasOwn(row, 'tabs_revision') ? row.tabs_revision : 0;
    if (!Number.isSafeInteger(revision) || revision < 0) problem('invalidRevision');
    const ranks = new Set();
    let lastBoard;
    for (const item of project.items) {
      if (Object.hasOwn(item, 'navigation_rank')) {
        if (!Number.isFinite(item.navigation_rank)) problem('invalidRank');
        if (ranks.has(item.navigation_rank)) problem('duplicateRank');
        ranks.add(item.navigation_rank);
      }
      if (Object.hasOwn(item, 'position')) {
        if (lastBoard?.position === item.position) duplicatePositions += 1;
        if (lastBoard && lastBoard.navigation_rank > item.navigation_rank)
          problem('boardOrderMismatch');
        lastBoard = item;
      }
    }
    const missing = project.items.filter((item) => !Object.hasOwn(item, 'navigation_rank')).length;
    missingRanks += missing;
    if (missing && (ranks.size || revision !== 0)) problem('partialOrder');
    if (Object.hasOwn(row, owner) || missing) {
      delete row[owner];
      row.tabs_revision = revision;
      writes.project.push({
        updateOne: {
          filter: { _id: row._id },
          update: { $unset: { [owner]: '' }, $set: { tabs_revision: revision } },
        },
      });
    }
    if (!startup && missing && !ranks.size) {
      project.items.forEach((item, index) => {
        const rank = (index + 1) * 65536;
        item.navigation_rank = rank; // eslint-disable-line no-param-reassign
        const table = Object.hasOwn(item, 'project_id') ? 'board' : 'discovery';
        writes[table].push({
          updateOne: { filter: { _id: item._id }, update: { $set: { navigation_rank: rank } } },
        });
      });
    }
  }
  const expected = writes.project.length && !startup ? fingerprint(db, rows) : review;
  if (
    marker &&
    (!['verifying', 'complete'].includes(marker.phase) ||
      !Number.isSafeInteger(marker.privateProjects) ||
      marker.privateProjects < 0 ||
      !/^[a-f0-9]{64}$/.test(marker.review) ||
      !/^[a-f0-9]{64}$/.test(marker.expected))
  )
    problem('invalidJournal');
  const verifying = marker?.phase === 'verifying' && !problems.invalidJournal;
  if (!startup && verifying && marker.expected !== review) problem('changedDuringUpgrade');
  if (marker && writes.project.length) problem('unexpectedLegacyRows');
  const report = {
    warning,
    projects: rows.project.length,
    privateProjects: verifying ? marker.privateProjects : privateProjects,
    managers: rows.project_manager.length,
    boards: rows.board.length,
    discoveries: rows.discovery.length,
    missingRanks,
    duplicatePositions,
    problems,
    phase: problems.invalidJournal
      ? 'invalid'
      : marker?.phase || (writes.project.length ? 'required' : 'ready'),
    review: verifying ? marker.review : review,
  };
  return { report, expected, writes, marker };
};

const blocked = (report) => Object.keys(report.problems).length !== 0;
// listIndexes cannot run in a transaction. An empty old installation may
// have only the obsolete index; allow startup and offer standalone cleanup.
const hasOldIndex = async (db) => {
  try {
    return await db.collection('project').indexExists(`${owner}_1`);
  } catch (error) {
    if (error.code === 26) return false; // NamespaceNotFound on an empty database
    throw error;
  }
};
const checkProjects = async (db) => {
  const { report } = await transact(db, () => inspect(db));
  return { ...report, oldOwnerIndex: await hasOldIndex(db) };
};
const assertProjectsReady = async (db) => {
  const { report } = await transact(db, () => inspect(db, { startup: true }));
  if (blocked(report) || !['ready', 'complete'].includes(report.phase))
    throw new UpgradeError(recovery);
};

const upgradeProjects = async (db, review, acknowledge) => {
  const pending = await transact(db, async () => {
    const { report, writes, expected, marker } = await inspect(db);
    if (blocked(report)) throw new UpgradeError(recovery);
    if (marker?.phase === 'complete') return false;
    if (!review || report.review !== review)
      throw new UpgradeError(`Review does not match. ${recovery}`);
    if (report.privateProjects && !acknowledge)
      throw new UpgradeError(`${warning} Explicit acknowledgement required.`);
    if (marker) return true;
    if (report.phase === 'ready') return false;
    // Either all data changes and the pending verification commit together,
    // or the original owner references still protect every affected project.
    await db.collection(journal).insertOne(
      {
        _id: 'main',
        phase: 'verifying',
        review,
        expected,
        privateProjects: report.privateProjects,
      },
      sessionOptions(),
    );
    for (const [table, operations] of Object.entries(writes)) {
      if (operations.length) await db.collection(table).bulkWrite(operations, sessionOptions());
    }
    return true;
  });
  if (!pending && !(await hasOldIndex(db))) return;
  try {
    await db.collection('project').dropIndex(`${owner}_1`, { writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error.code !== 27) throw error; // IndexNotFound on resume or a non-indexed fixture
  }
  if (!pending) return;
  await transact(db, async () => {
    const { report, marker } = await inspect(db);
    if (blocked(report) || marker?.phase !== 'verifying' || marker.review !== review)
      throw new UpgradeError(recovery);
    await db
      .collection(journal)
      .updateOne({ _id: 'main' }, { $set: { phase: 'complete' } }, sessionOptions());
  });
};

module.exports = { assertProjectsReady, checkProjects, upgradeProjects, UpgradeError };
