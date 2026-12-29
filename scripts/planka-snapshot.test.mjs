import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { analyze, assertCatalog, mappedRecords, mapRow } from './planka-snapshot.mjs';
import { projectPolicy, publish } from './planka-migrate.mjs';
import { hashFile } from './planka-media.mjs';
import { expectedMigrations } from './planka-schema.mjs';
import catalog from './planka-v231-catalog.json' with { type: 'json' };

const row = (table, values = {}) =>
  Object.fromEntries(Object.keys(catalog[table]).map((key) => [key, values[key] ?? null]));

test('pins the complete catalog and keeps decimal identifiers and Planner field types', () => {
  assertCatalog(catalog);
  const { owner_project_manager_id, ...project } = catalog.project;
  assert.equal(owner_project_manager_id, 'int8');
  assert.throws(() => assertCatalog({ ...catalog, project }), /differs from/);
  assert.throws(() => assertCatalog({ ...catalog, unknown: { id: 'int8' } }), /differs from/);
  assert.throws(
    () => assertCatalog({ ...catalog, card: { ...catalog.card, id: 'int4' } }),
    /differs from/,
  );
  const doc = mapRow(
    'background_image',
    row('background_image', {
      id: '1100000000000000101',
      project_id: '1100000000000000100',
      size: '8',
      created_at: '2026-01-01T00:00:00.123456',
    }),
  );
  assert.equal(doc._id, '1100000000000000101');
  assert.equal(doc.project_id, '1100000000000000100');
  assert.equal(doc.size, '8');
  assert.equal(doc.created_at.toISOString(), '2026-01-01T00:00:00.123Z');
  assert.throws(
    () => mapRow('background_image', { ...row('background_image', { id: '1' }), extra: null }),
    /unmapped/,
  );
});

function snapshot(extra = []) {
  return [
    ['catalog', catalog],
    ['ledger', expectedMigrations, [0]],
    ['config', row('config', { id: '1' })],
    ['internal_config', row('internal_config', { id: '1' })],
    [
      'storage_usage',
      row('storage_usage', {
        id: '1',
        total: '0',
        user_avatars: '0',
        background_images: '0',
        attachments: '0',
      }),
    ],
    ...extra,
    ['end'],
  ].map((value) => JSON.stringify(value));
}

test('analyzes a complete capture and refuses incomplete or dangling workspace data', async () => {
  const result = await analyze(
    snapshot([
      ['notification_service', row('notification_service', { id: '9007199254740993012' })],
    ]),
  );
  assert.equal(result.counts.notification_service, 1);
  assert.equal(result.highest, 9007199254740993012n);
  await assert.rejects(analyze(snapshot().slice(0, -1)), /incomplete/);
  await assert.rejects(
    analyze(snapshot([['card', row('card', { id: '100', board_id: '101', list_id: '102' })]])),
    /relationship/,
  );
});

const workspace = (owner = '31') =>
  [
    ['project', { id: '11', name: 'Confidential', owner_project_manager_id: owner }],
    ['project', { id: '12' }],
    ['project_manager', { id: '31', project_id: '11', user_id: '21' }],
    ['project_manager', { id: '32', project_id: '12', user_id: '21' }],
    ['user_account', { id: '21', email: 'fixture@example.invalid', role: 'admin' }],
    ['board', { id: '43', project_id: '11', position: 100 }],
    ['board', { id: '44', project_id: '12', position: 100 }],
    ['board', { id: '41', project_id: '11', position: 100 }],
    ['board', { id: '42', project_id: '11', position: 5 }],
    [
      'board_membership',
      { id: '51', board_id: '41', project_id: '11', user_id: '21', role: 'viewer' },
    ],
  ].map(([table, values]) => [table, row(table, values)]);

async function fixture(t) {
  const server = await mkdtemp(path.join(tmpdir(), 'planka-policy-'));
  t.after(() => rm(server, { recursive: true, force: true }));
  const directory = path.join(server, '.planner-migration');
  await mkdir(directory, { mode: 0o700 });
  const file = path.join(directory, 'planka-snapshot.ndjson');
  const content = snapshot(workspace()).join('\n');
  await writeFile(file, content, { mode: 0o600 });
  return { server, directory, file, content };
}

test('validates owner, manager and placement relationships before publication', async () => {
  for (const owner of ['32', '99'])
    await assert.rejects(analyze(snapshot(workspace(owner))), /same project/);
  const invalid = workspace();
  invalid[2][1].user_id = null;
  await assert.rejects(analyze(snapshot(invalid)), /manager relationship/);
  await assert.rejects(
    analyze(snapshot(workspace().filter(([, doc]) => doc.id !== '32'))),
    /no manager/,
  );
  const mismatch = workspace();
  mismatch.find(([table]) => table === 'board_membership')[1].project_id = '12';
  await assert.rejects(analyze(snapshot(mismatch)), /different project/);
  const duplicate = workspace();
  duplicate.push(['board_membership', { ...duplicate.at(-1)[1], id: '52' }]);
  await assert.rejects(analyze(snapshot(duplicate)), /relationship/);
  const missing = workspace();
  missing[5][1].position = null;
  await assert.rejects(analyze(snapshot(missing)), /placement/);
  assert.equal((await analyze(snapshot(workspace(null)))).privateProjects, 0);
});

test('maps both project types and per-project board order without changing protected evidence', async (t) => {
  const { file, content } = await fixture(t);
  const result = await analyze(content.split('\n'));
  assert.equal(result.privateProjects, 1);
  const docs = new Map();
  for await (const [, doc] of mappedRecords(file, result)) docs.set(doc._id, doc);
  for (const id of ['11', '12']) {
    assert.equal(Object.hasOwn(docs.get(id), 'owner_project_manager_id'), false);
    assert.equal(docs.get(id).tabs_revision, 0);
  }
  assert.deepEqual(
    ['42', '41', '43', '44'].map((id) => docs.get(id).navigation_rank),
    [65536, 131072, 196608, 65536],
  );
  assert.equal(docs.get('42').position, 5);
  assert.equal(docs.get('31').user_id, '21');
  assert.equal(docs.get('51').role, 'viewer');
  assert.equal(await readFile(file, 'utf8'), content);
});

function review(state) {
  let token;
  assert.throws(
    () => projectPolicy(state, 1),
    (error) => {
      assert.match(
        error.message,
        /Formerly private Planka projects: 1.*administrators.*full project read access/,
      );
      assert.doesNotMatch(error.message, /Confidential|fixture@/);
      [, token] = error.message.match(/--acknowledge-admin-access ([a-f0-9]{64})/u);
      return true;
    },
  );
  return token;
}

test('approval is exact, required on recovery and cannot retrofit an old publishing or committed journal', () => {
  const state = {
    phase: 'verified',
    run: randomUUID(),
    fingerprint: 'source',
    snapshot: 'capture',
  };
  const token = review(state);
  assert.equal(projectPolicy(state, 1, token), token);
  assert.ok(projectPolicy(state, 0));
  for (const key of ['snapshot', 'run', 'fingerprint'])
    assert.throws(() => projectPolicy({ ...state, [key]: 'other' }, 1, token), /After review/);
  assert.throws(() => projectPolicy(state, 2, token), /After review/);
  assert.throws(() => projectPolicy(state, 0, token), /does not match/);
  for (const phase of ['publishing', 'committed']) {
    const saved = { ...state, phase, privateProjects: 1, projectPolicy: token };
    assert.equal(projectPolicy(saved, 1), token);
    assert.throws(() => projectPolicy({ ...state, phase }, 1, token), /legacy journal/);
    assert.throws(() => projectPolicy({ ...saved, snapshot: 'other' }, 1), /legacy journal/);
    assert.throws(() => projectPolicy({ ...saved, privateProjects: 0 }, 1), /legacy journal/);
  }
});

test(
  'MongoDB: refuse before publication, resume exact rows after interruption and preserve source',
  { skip: !process.env.PLANNER_TEST_MONGODB, timeout: 30000 },
  async (t) => {
    const { server, directory, file, content } = await fixture(t);
    const uri = new URL(process.env.PLANNER_TEST_MONGODB);
    uri.pathname = `/planner_import_${randomUUID().replaceAll('-', '')}`;
    const require = createRequire(new URL('../server/package.json', import.meta.url));
    const { MongoClient } = require('mongodb');
    const client = new MongoClient(uri.href);
    const db = client.db();
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    const bundle = { server, config: { MONGODB_URI: uri.href } };
    const source = { storage: { type: 'bind', source: path.join(server, 'source') } };
    const stateFile = path.join(directory, 'state.json');
    const inventory = path.join(directory, 'media-inventory.json');
    await writeFile(inventory, '[]');
    const state = {
      phase: 'verified',
      run: randomUUID(),
      fingerprint: 'source',
      snapshot: (await hashFile(file)).sha256,
      media: (await hashFile(inventory)).sha256,
    };
    await writeFile(stateFile, JSON.stringify(state));
    const resume = async (token) =>
      publish(
        bundle,
        source,
        directory,
        stateFile,
        JSON.parse(await readFile(stateFile, 'utf8')),
        new AbortController().signal,
        token,
      );
    const token = review(state);
    await assert.rejects(resume(), /After review/);
    await assert.rejects(resume('0'.repeat(64)), /After review/);
    await writeFile(file, content.replace('Confidential', 'Edited'));
    await assert.rejects(resume(token), /staging files changed/);
    await writeFile(file, content);
    assert.deepEqual(await db.listCollections().toArray(), []);
    const media = path.join(directory, 'media');
    await mkdir(media);
    const unexpected = path.join(media, 'unexpected');
    await writeFile(unexpected, 'stop after rows');
    await assert.rejects(resume(token), /local media/);
    const guard = db.collection('planner_import_guard');
    assert.equal((await guard.findOne()).committed, false);
    await guard.updateOne({ _id: 'main' }, { $unset: { projectPolicy: '' } });
    await assert.rejects(resume(), /another import or project policy/);
    await guard.updateOne({ _id: 'main' }, { $set: { projectPolicy: token } });
    const projects = db.collection('project');
    assert.equal(await projects.countDocuments({ owner_project_manager_id: { $exists: true } }), 0);
    await projects.updateOne({ _id: '11' }, { $set: { owner_project_manager_id: '31' } });
    await assert.rejects(resume(), /unexpected Planner record/);
    await projects.updateOne({ _id: '11' }, { $unset: { owner_project_manager_id: '' } });
    await rm(unexpected);
    await resume();
    assert.equal((await guard.findOne({ projectPolicy: token })).committed, true);
    assert.equal(await projects.countDocuments({ tabs_revision: 0 }), 2);
    assert.equal(
      await db.collection('project_manager').countDocuments({ _id: '31', user_id: '21' }),
      1,
    );
    assert.equal(
      await db.collection('board_membership').countDocuments({ _id: '51', role: 'viewer' }),
      1,
    );
    assert.equal(await db.collection('board').countDocuments({ navigation_rank: 65536 }), 2);
    assert.equal(await readFile(file, 'utf8'), content);
  },
);
