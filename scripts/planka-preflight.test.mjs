import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  checkCleanDatabase,
  checkEndpoints,
  checkStorage,
  preflight,
} from './planka-preflight.mjs';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const { ensureSchema, seedDefaults } = require('./db/schema');

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'planner-preflight-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const server = path.join(root, 'planner');
  const sourceDir = path.join(root, 'planka');
  await mkdir(server);
  await mkdir(sourceDir);
  return {
    bundle: { server, config: { BASE_URL: 'http://127.0.0.1:1337/planner', PORT: '1337' } },
    source: {
      method: 'compose',
      config: { BASE_URL: 'http://localhost:1337' },
      publishedPorts: [3000],
      storage: { type: 'bind', source: sourceDir },
    },
  };
}

function fakeDb(records) {
  return {
    listCollections() {
      return {
        toArray: async () => Object.keys(records).map((name) => ({ name, type: 'collection' })),
      };
    },
    collection(name) {
      return { find: () => ({ limit: () => ({ toArray: async () => records[name] }) }) };
    },
  };
}

const pristine = () =>
  Object.fromEntries(
    Object.entries(seedDefaults()).map(([name, values]) => [
      name,
      [{ _id: name === 'planner_sequence' ? 'main' : '1', ...values }],
    ]),
  );

test('accepts absent, empty and seeded MongoDB state and refuses accounts, changed settings and import state', async () => {
  await checkCleanDatabase(fakeDb({}));
  await checkCleanDatabase(fakeDb({ ...pristine(), user_account: [] }));
  const account = { _id: '1000000000000000007', email: 'fixture@example.invalid' };
  const records = { ...pristine(), user_account: [account] };
  await assert.rejects(checkCleanDatabase(fakeDb(records)), /existing accounts or workspace data/);
  assert.deepEqual(records.user_account, [account]);
  delete records.user_account;
  records.config[0].smtp_host = 'do-not-print.example.invalid';
  await assert.rejects(
    checkCleanDatabase(fakeDb(records)),
    (error) => /modified settings/.test(error.message) && !error.message.includes('do-not-print'),
  );
  assert.equal(records.config[0].smtp_host, 'do-not-print.example.invalid');
  await assert.rejects(checkCleanDatabase(fakeDb({ planner_migration: [] })), /migration state/);
});

test('refuses shared paths, symlinks and stored files without touching either store', async (t) => {
  const { bundle, source } = await fixture(t);
  const data = path.join(bundle.server, 'data');
  const original = path.join(source.storage.source, 'original.txt');
  await writeFile(original, 'original');
  await checkStorage(bundle, source);
  await symlink(source.storage.source, data, 'dir');
  await assert.rejects(checkStorage(bundle, source), /paths overlap/);
  await rm(data);
  await mkdir(path.join(data, 'private'), { recursive: true });
  const stored = path.join(data, 'private/existing.txt');
  await writeFile(stored, 'protected');
  await assert.rejects(checkStorage(bundle, source), /existing file/);
  assert.equal(await readFile(stored, 'utf8'), 'protected');
  assert.equal(await readFile(original, 'utf8'), 'original');
});

test('requires a distinct Planner S3 bucket and rejects unverifiable Docker volumes', async (t) => {
  const { bundle, source } = await fixture(t);
  source.storage = { type: 's3', bucket: 'old' };
  Object.assign(bundle.config, { S3_REGION: 'eu-central-1', S3_BUCKET: 'old' });
  await assert.rejects(
    checkStorage(bundle, source, {
      emptyBucket() {
        assert.fail('shared bucket/list');
      },
    }),
    /separate Planner S3 bucket/,
  );
  bundle.config.S3_BUCKET = 'new';
  await checkStorage(bundle, source, {
    emptyBucket(_bundle, bucket) {
      assert.equal(bucket, 'new');
    },
  });
  delete bundle.config.S3_REGION;
  source.storage = { type: 'volume', volumeName: 'fixture-data' };
  await assert.rejects(
    checkStorage(bundle, source, {
      invoke(bin, args) {
        assert.equal(bin, 'docker');
        assert.deepEqual(args, ['volume', 'inspect', '--', 'fixture-data']);
        return JSON.stringify([
          {
            Name: 'fixture-data',
            Driver: 'local',
            Mountpoint: '/docker/data',
            Options: { type: 'nfs' },
          },
        ]);
      },
    }),
    /independent local Docker volume/,
  );
});

test('refuses duplicate routes, duplicate configured ports and a real occupied listener', async (t) => {
  const { bundle, source } = await fixture(t);
  await checkEndpoints(bundle, source, (port) => assert.equal(port, 1337));
  source.config.BASE_URL = bundle.config.BASE_URL;
  await assert.rejects(checkEndpoints(bundle, source), /share an endpoint/);
  source.config.BASE_URL = 'http://127.0.0.1:3000';
  await checkEndpoints(bundle, source, async () => {});
  source.config.BASE_URL = 'http://127.0.0.1:3000/planner/planka';
  await assert.rejects(checkEndpoints(bundle, source), /unsupported order of nested paths/);
  source.config.BASE_URL = 'http://localhost:3000';
  source.publishedPorts = [1337];
  await assert.rejects(checkEndpoints(bundle, source), /same TCP listener/);
  source.publishedPorts = [3000];
  const listener = createServer();
  await new Promise((resolve, reject) =>
    listener.once('error', reject).listen(0, '127.0.0.1', resolve),
  );
  t.after(() => new Promise((resolve) => listener.close(resolve)));
  bundle.config.PORT = `${listener.address().port}`;
  await assert.rejects(checkEndpoints(bundle, source), /already occupied/);
  assert.equal(listener.listening, true);
});

test('checks guard and conflicting startup configuration before calling preflight backends', async (t) => {
  const { bundle, source } = await fixture(t);
  const never = () => assert.fail('refusal should not contact backends');
  const dependencies = { endpoints: never, storage: never, mongo: never };
  const journal = path.join(bundle.server, '.planner-migration');
  await writeFile(journal, 'owned by another run');
  await assert.rejects(preflight(bundle, source, dependencies), /prior Planner migration/);
  assert.equal(await readFile(journal, 'utf8'), 'owned by another run');
  await rm(journal);
  bundle.config.DEFAULT_ADMIN_EMAIL = 'do-not-print@example.invalid';
  await assert.rejects(
    preflight(bundle, source, dependencies),
    (error) =>
      /Remove Planner DEFAULT_ADMIN_EMAIL/.test(error.message) &&
      !error.message.includes('do-not-print'),
  );
});

test(
  'real MongoDB replica set: read-only account preflight accepts seeds and refuses persistent changes',
  { skip: !process.env.PLANNER_TEST_MONGODB, timeout: 20_000 },
  async (t) => {
    const { randomUUID } = await import('node:crypto');
    const { MongoClient } = require('mongodb');
    const client = new MongoClient(process.env.PLANNER_TEST_MONGODB);
    const suffix = randomUUID().replaceAll('-', '');
    const name = `planner_preflight_${suffix}`;
    const db = client.db(name);
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    assert.ok((await db.command({ hello: 1 })).setName);
    await checkCleanDatabase(db);
    assert.deepEqual(await db.listCollections().toArray(), []);
    await ensureSchema(db);
    await checkCleanDatabase(db);
    await db
      .collection('internal_config')
      .updateOne({ _id: '1' }, { $set: { user_limit_revision: 1 } });
    await checkCleanDatabase(db);
    await db
      .collection('user_account')
      .insertOne({ _id: '1000000000000000007', email: 'test@example.invalid' });
    await assert.rejects(checkCleanDatabase(db), /existing accounts/);
    assert.equal(await db.collection('user_account').countDocuments(), 1);
    await db.collection('user_account').deleteMany({});
    await db
      .collection('config')
      .updateOne({ _id: '1' }, { $set: { smtp_host: 'test.example.invalid' } });
    await assert.rejects(checkCleanDatabase(db), /modified settings/);
    assert.equal((await db.collection('config').findOne()).smtp_host, 'test.example.invalid');
  },
);
