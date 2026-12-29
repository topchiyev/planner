/* eslint-disable no-await-in-loop, no-restricted-syntax */
const assert = require('node:assert/strict');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { storageId } = require('../../../discovery/file-storage');
const { assertStartupAllowed, ensureSchema, workspaceCollections } = require('../../../db/schema');
const { checkProjects, upgradeProjects } = require('../../../db/project-upgrade');

const bytes = Buffer.from('confidential synthetic evidence');
const source = {
  name: 'confidential.txt',
  size: bytes.length,
  mimeType: 'text/plain',
  userId: '4',
  questionId: null,
};
const legacy = {
  user_account: ['admin', 'projectOwner', 'boardUser', 'boardUser'].map((role, i) => ({
    _id: String(i + 1),
    role,
    email: `confidential${i}@example.test`,
    is_deactivated: false,
  })),
  project: [
    { _id: '10', name: 'confidential', owner_project_manager_id: '20', is_hidden: true },
    { _id: '11', name: 'confidential', owner_project_manager_id: null, is_hidden: false },
  ],
  project_manager: [
    { _id: '20', project_id: '10', user_id: '2' },
    { _id: '21', project_id: '11', user_id: '1' },
  ],
  project_favorite: [{ _id: '22', project_id: '10', user_id: '3' }],
  board: [
    { _id: '30', project_id: '10', position: 100, ticket_counters: { FR: 42 } },
    { _id: '32', project_id: '10', position: 50 },
    { _id: '31', project_id: '10', position: 50 },
    { _id: '33', project_id: '11', position: 10 },
  ],
  board_membership: [{ _id: '40', board_id: '30', project_id: '10', user_id: '3', role: 'editor' }],
  card: [{ _id: '41', board_id: '30', ticket_code: 'FR-42' }],
  discovery: [
    { _id: '51', projectId: '10', title: 'confidential', status: 'active', revision: 3 },
    { _id: '50', projectId: '10', title: 'confidential', status: 'archived', revision: 7 },
  ],
  discovery_member: [{ _id: '52', discoveryId: '51', userId: '4', projectId: '10' }],
  discovery_version: [
    {
      _id: '53',
      discoveryId: '50',
      revision: 7,
      ordinal: 0,
      kind: 'source',
      entityId: '56',
      record: { id: '56', ...source },
    },
  ],
  discovery_draft: [
    { _id: '54', discoveryId: '51', userId: '4', questionId: '55', text: 'confidential' },
  ],
  discovery_source: [{ _id: '56', discoveryId: '50', ...source }],
  uploaded_file: [
    { _id: storageId('56'), references_total: 1, type: 'attachment', size: String(bytes.length) },
  ],
};

describe('Native Planner project upgrade', function suite() {
  this.timeout(60000);
  let db;
  let env;
  // Never touch the real bundle lock, migration journal, .env or uploads.
  const server = path.resolve(__dirname, '../../..');
  let cwd;
  let original;
  before(async () => {
    cwd = await fs.mkdtemp(path.join(tmpdir(), 'planner-upgrade-'));
    await fs.cp(path.join(server, 'db'), path.join(cwd, 'db'), { recursive: true });
    for (const dir of ['node_modules', 'utils', 'api']) {
      await fs.symlink(path.join(server, dir), path.join(cwd, dir), 'dir');
    }
    original = path.join(cwd, 'data/private/attachments', storageId('56'), 'original');
    await fs.mkdir(path.dirname(original), { recursive: true });
    await fs.writeFile(original, bytes);
  });
  after(async () => {
    if (cwd) await fs.rm(cwd, { force: true, recursive: true });
  });
  const run = (...args) => promisify(execFile)(process.execPath, args, { cwd, env });
  const cli = (...args) => run('db/upgrade-projects.js', ...args);
  const seed = async () => {
    for (const [table, records] of Object.entries(legacy)) {
      await db.collection(table).insertMany(structuredClone(records));
    }
    await db.collection('project').createIndex({ owner_project_manager_id: 1 });
  };
  const interrupt = (table, method) => ({
    client: db.client,
    databaseName: db.databaseName,
    collection(name) {
      const collection = db.collection(name);
      if (name === table)
        collection[method] = async () => {
          throw new Error('interrupted');
        };
      return collection;
    },
  });
  const snapshot = async () => {
    const result = {};
    for (const { name } of await db.listCollections().toArray()) {
      result[name] = await db.collection(name).find().sort({ _id: 1 }).toArray();
    }
    return result;
  };
  beforeEach(() => {
    const { client, db: base } = sails.getDatastore().manager;
    assert.match(base.databaseName, /^planner_test_[a-f0-9]+$/);
    db = client.db(`${base.databaseName}_upgrade`);
    env = {
      ...process.env,
      MONGODB_URI: process.env.MONGODB_URI.replace(base.databaseName, db.databaseName),
    };
  });
  afterEach(async () => {
    await db.dropDatabase();
  });

  it('requires no conversion for fresh, current or verified imported projects', async () => {
    await assertStartupAllowed(db);
    assert.deepEqual(await db.listCollections().toArray(), []);
    await db.collection('project').createIndex({ owner_project_manager_id: 1 });
    const empty = await checkProjects(db);
    assert.equal(empty.oldOwnerIndex, true);
    await upgradeProjects(db, empty.review, false);
    assert.equal((await checkProjects(db)).oldOwnerIndex, false);
    await ensureSchema(db);
    assert.ok(workspaceCollections.includes('project'));
    const receipt = (await db.collection('browser_create_receipt').indexes()).find(
      ({ key }) => key.expiresAt,
    );
    // Absolute expiry is stored on the receipt; delayed keys are rejected even after cleanup.
    assert.equal(receipt.expireAfterSeconds, 0);
    await db.collection('user_account').insertOne({ _id: '1', role: 'admin' });
    await db.collection('project').insertOne({ _id: '11' });
    await db.collection('project_manager').insertOne({ _id: '21', project_id: '11', user_id: '1' });
    await assertStartupAllowed(db);
    await db.collection('planner_import_guard').insertOne({ _id: 'main', committed: true });
    await db.collection('project').updateOne({}, { $set: { tabs_revision: 0 } });
    await db
      .collection('board')
      .insertOne({ _id: '33', project_id: '11', navigation_rank: 65536, position: 1 });
    await assertStartupAllowed(db);
    assert.equal((await checkProjects(db)).phase, 'ready');
  });

  it('holds the lifecycle lock, reports counts only, and blocks both initializers before writing', async () => {
    await seed();
    const before = await snapshot();
    const lock = path.join(cwd, '.planner-lifecycle.lock');
    await fs.writeFile(lock, 'occupied', { flag: 'wx' });
    try {
      await assert.rejects(cli('--check'), /lifecycle lock/);
      assert.equal(await fs.readFile(lock, 'utf8'), 'occupied');
    } finally {
      await fs.unlink(lock);
    }
    const { stdout } = await cli('--check');
    assert.doesNotMatch(stdout, /confidential|FR-42/);
    const report = JSON.parse(stdout);
    assert.equal(report.privateProjects, 1);
    assert.equal(report.missingRanks, 6);
    assert.equal(report.duplicatePositions, 1);
    assert.deepEqual(report.problems, {});
    assert.match(report.warning, /administrators/);
    await assert.rejects(cli('--apply', report.review), /acknowledgement required/);
    await assert.rejects(run('db/init.js'), /upgrade-projects/);
    await assert.rejects(
      run(
        '-e',
        `require('./db/adapter').registerDatastore({identity:'gate'}, {}, error => {
      if (error) { console.error(error.message); process.exitCode = 1; }
      else process.exit(0);
    });`,
      ),
      /upgrade-projects/,
    );
    assert.deepEqual(await snapshot(), before);
    await db.collection('board').updateOne({ _id: '30' }, { $set: { position: 99 } });
    await assert.rejects(
      cli('--apply', report.review, '--acknowledge-admin-read'),
      /does not match/,
    );
    const changed = await checkProjects(db);
    assert.notEqual(changed.review, report.review);
    const result = await cli('--apply', changed.review, '--acknowledge-admin-read');
    assert.equal(JSON.parse(result.stdout).phase, 'complete');
    assert.deepEqual(await fs.readFile(original), bytes);
    await assertStartupAllowed(db);
    const directory = path.join(cwd, '.planner-migration');
    await fs.mkdir(directory);
    try {
      await assert.rejects(run('db/init.js'), /incomplete database import/);
      await assert.rejects(cli('--check'), /incomplete database import/);
    } finally {
      await fs.rmdir(directory);
    }
  });

  it('keeps owner validation out of orphan cleanup and converts shared-only data without an access acknowledgement', async () => {
    await seed();
    await db
      .collection('project')
      .updateOne({ _id: '10' }, { $set: { owner_project_manager_id: '999' } });
    const { stdout } = await run('db/clean-orphaned-records.js');
    assert.doesNotMatch(stdout, /owned by|missing project manager/);
    assert.equal((await checkProjects(db)).problems.invalidOwner, 1);
    await db
      .collection('project')
      .updateOne({ _id: '10' }, { $set: { owner_project_manager_id: null } });
    await db.collection('project').dropIndex('owner_project_manager_id_1');
    const report = await checkProjects(db);
    assert.equal(report.privateProjects, 0);
    await upgradeProjects(db, report.review, false);
    await assertStartupAllowed(db);
    assert.equal((await checkProjects(db)).phase, 'complete');
  });

  it('does not bypass an incomplete import or reconcile broken relationships by deleting data', async () => {
    await seed();
    await db.collection('planner_import_guard').insertOne({ _id: 'main', committed: false });
    await assert.rejects(assertStartupAllowed(db), /incomplete database import/);
    await assert.rejects(upgradeProjects(db, 'bad', true), /incomplete database import/);
    await db.collection('planner_import_guard').updateOne({}, { $set: { committed: true } });
    await db
      .collection('project')
      .updateOne({ _id: '10' }, { $set: { owner_project_manager_id: '21' } });
    await db.collection('user_account').deleteOne({ _id: '2' });
    await db.collection('discovery').updateMany({}, { $set: { navigation_rank: 1 } });
    await db.collection('board_membership').updateOne({}, { $set: { project_id: '11' } });
    const before = await snapshot();
    const { problems, review } = await checkProjects(db);
    assert.equal(problems.invalidManager, 1);
    assert.equal(problems.invalidOwner, 1);
    assert.equal(problems.duplicateRank, 1);
    assert.equal(problems.partialOrder, 1);
    assert.equal(problems.invalidBoardMember, 1);
    await assert.rejects(upgradeProjects(db, review, true), /Keep Planner stopped/);
    await assert.rejects(assertStartupAllowed(db), /Keep Planner stopped/);
    assert.deepEqual(await snapshot(), before);
  });

  it('binds acknowledgement to project identities, not counts, and rolls back an interrupted data write', async () => {
    await seed();
    const first = await checkProjects(db);
    const projects = db.collection('project');
    await projects.updateOne({ _id: '10' }, { $set: { owner_project_manager_id: null } });
    await projects.updateOne({ _id: '11' }, { $set: { owner_project_manager_id: '21' } });
    const next = await checkProjects(db);
    assert.equal(first.privateProjects, next.privateProjects);
    assert.notEqual(first.review, next.review);
    await assert.rejects(upgradeProjects(db, first.review, true), /does not match/);
    const before = await snapshot();
    await assert.rejects(
      upgradeProjects(interrupt('discovery', 'bulkWrite'), next.review, true),
      /interrupted/,
    );
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(await checkProjects(db), next);
    await assert.rejects(assertStartupAllowed(db), /Keep Planner stopped/);
  });

  it('resumes only the approved state, verifies preservation and never resets later moves', async () => {
    await seed();
    const before = await snapshot();
    const { review } = await checkProjects(db);
    const project = db.collection('project');
    await assert.rejects(
      upgradeProjects(interrupt('project', 'dropIndex'), review, true),
      /interrupted/,
    );
    assert.equal((await checkProjects(db)).phase, 'verifying');
    assert.equal(await project.countDocuments({ owner_project_manager_id: { $exists: true } }), 0);
    await assert.rejects(assertStartupAllowed(db), /Keep Planner stopped/);
    await assert.rejects(upgradeProjects(db, review, false), /acknowledgement/);
    await assert.rejects(upgradeProjects(db, 'other', true), /does not match/);
    await db.collection('project_manager').updateOne({ _id: '20' }, { $set: { user_id: '3' } });
    await assert.rejects(upgradeProjects(db, review, true), /Keep Planner stopped/);
    await db.collection('project_manager').updateOne({ _id: '20' }, { $set: { user_id: '2' } });
    await upgradeProjects(db, review, true);
    await upgradeProjects(db, review, true);
    await assertStartupAllowed(db);
    assert.ok(!(await project.indexes()).some(({ key }) => key.owner_project_manager_id));
    const after = await snapshot();
    delete after.planner_project_upgrade;
    for (const row of before.project) {
      delete row.owner_project_manager_id;
      row.tabs_revision = 0;
    }
    for (const item of [...before.board, ...before.discovery]) {
      item.navigation_rank =
        item._id === '33' ? 65536 : (['31', '32', '30', '50', '51'].indexOf(item._id) + 1) * 65536;
    }
    assert.deepEqual(after, before);
    await db.collection('discovery').updateOne({ _id: '50' }, { $set: { navigation_rank: 100 } });
    await project.updateOne({ _id: '10' }, { $inc: { tabs_revision: 1 } });
    const moved = await snapshot();
    await upgradeProjects(db, review, true);
    await assertStartupAllowed(db);
    assert.deepEqual(await snapshot(), moved);
    await db.collection('project_manager').deleteOne({ _id: '20' });
    await assert.rejects(assertStartupAllowed(db), /Keep Planner stopped/);
  });
});
