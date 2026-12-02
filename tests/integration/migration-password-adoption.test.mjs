import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, createSecretKey, randomBytes, randomUUID } from 'node:crypto';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { hash } from 'bcryptjs';
import { adoptPlankaPasswords } from '../../apps/backend/dist/application/migration/adopt-passwords.js';
import { createPasswordHasher } from '../../apps/backend/dist/application/auth/password.js';
import { parsePlankaCredentialCopy, readPlankaCredentialCapture } from '../../apps/backend/dist/application/migration/planka-credential-source.js';
import { acquireWriterDirectory } from '../../apps/backend/dist/application/command-gate/writer-lease.js';
import { migrationAdminFixture } from '../support/migration-admin-fixture.mjs';
import { withFixtureMongo } from '../support/fixture-mongo.ts';

const mismatch = (error) => error?.fault === 'credential-adoption';
const copyHeader = 'COPY public.user_account (id, email, username, role, is_deactivated, is_totp_enabled, password) FROM stdin;';
const copy = (rows) => Buffer.from(`${copyHeader}\n${rows.map((row) => row.join('\t')).join('\n')}\n\\.\n`);
const digest = (value) => createHash('sha256').update(value).digest('hex');

test('custom dump input is bound to the protected run before decoding and never returns partial COPY data', async () => {
  const root = await mkdtemp(join(homedir(), '.planner-credential-fixture-'));
  await chmod(root, 0o700);
  try {
    const dump = Buffer.from('PGDMP synthetic descriptor fixture');
    const source = { release: '2.3.1', edition: 'community', instanceId: randomUUID(), postgresVersion: '17.4', dumpSha256: digest(dump) };
    const manifest = Buffer.from(JSON.stringify({ formatVersion: 1, source, capturedAt: new Date().toISOString(),
      asset: { kind: 'directory', snapshotId: randomUUID(), manifestSha256: '0'.repeat(64) } }));
    const path = join(root, 'manifest.json');
    const dumpPath = join(root, 'source.dump');
    await writeFile(path, manifest, { mode: 0o600 });
    await writeFile(dumpPath, dump, { mode: 0o600 });
    const owner = { uid: process.getuid(), gid: process.getgid() };
    const run = { manifestSha256: digest(manifest), source };
    const rows = [['9007199254740993', 'fixture@example.test', '\\N', 'boardUser', 't', 'f', '\\N']];
    const check = (value, use = () => copy(rows)) => readPlankaCredentialCapture(path, owner, run, value, use);
    assert.deepEqual(await check(run.manifestSha256), [{ sourceId: rows[0][0], email: rows[0][1], username: null,
      role: 'boardUser', disabled: true, requiresMfa: false, bcrypt: null }]);
    let calls = 0;
    const observe = () => { calls++; return copy(rows); };
    await assert.rejects(check('9'.repeat(64), observe), mismatch);
    await writeFile(dumpPath, Buffer.concat([dump, Buffer.from('changed')]), { mode: 0o600 });
    await assert.rejects(check(run.manifestSha256, observe), mismatch);
    assert.equal(calls, 0);
    for (const malformed of [Buffer.from(copyHeader), Buffer.from(`${copyHeader}\n\\.\n${copyHeader}\n\\.\n`),
      copy([rows[0].slice(0, 6)]), copy([[...rows[0].slice(0, 6), '\\z']])]) {
      assert.throws(() => parsePlankaCredentialCopy(malformed), mismatch);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('native Mongo command logging stays off even with Mongo debug output requested', async () => {
  await withFixtureMongo(async (mongo) => {
    const canary = 'synthetic-protected-verifier-canary';
    await mongo.db.collection('credentialTest').insertOne({ proof: canary });
    const { username, password } = mongo.client.options.credentials;
    const testClient = new URL('../../apps/backend/dist/native/mongo-identity.js', import.meta.url).href;
    const child = spawn(process.execPath, ['--input-type=module', '-e', `
      import { mongoClient } from ${JSON.stringify(testClient)};
      const [endpoint, database, username, password] = JSON.parse(await Array.fromAsync(process.stdin).then((chunks) => Buffer.concat(chunks).toString()));
      const client = mongoClient(endpoint, database, username, password);
      try {
        const row = await client.db(database).collection('credentialTest').findOne();
        if (typeof row?.proof !== 'string') process.exitCode = 2;
      } finally { await client.close(); }
    `], { env: { ...process.env, MONGODB_LOG_ALL: 'debug', MONGODB_LOG_COMMAND: 'debug' }, stdio: ['pipe', 'pipe', 'pipe'] });
    const logs = [];
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => logs.push(chunk));
    child.stdin.end(JSON.stringify([encodeURIComponent(mongo.socketPath), mongo.db.databaseName, username, password]));
    const code = await new Promise((resolve, reject) => { child.once('close', resolve); child.once('error', reject); });
    assert.equal(code, 0);
    assert.equal(Buffer.concat(logs).includes(canary), false);
  });
});

test('adoption reconciles exact source bindings first, preserves a writable generation, and never resurrects credentials', { timeout: 40_000 }, async () => {
  await withFixtureMongo(async (mongo) => {
    const { db, run, seed, hasher } = await migrationAdminFixture(mongo);
    const map = db.collection('importIds');
    const users = db.collection('users');
    const { generationId } = run;
    const admin = await seed('101');
    const native = await hasher.encode('Native synthetic recovery phrase');
    await users.updateOne(admin, { $set: { 'localAuth.passwordVerifier': native, 'localAuth.credentialsVersion': 2 } });
    const first = await seed('9007199254740992', { role: 'boardUser' });
    const second = await seed('9007199254740993', { role: 'boardUser', mfa: true });
    const disabled = await seed('102', { disabled: true });
    const reset = await seed('103');
    await users.updateOne(reset, { $set: { 'localAuth.credentialsVersion': 3 } });
    const renamed = await seed('104');
    await users.updateOne(renamed, { $set: { normalizedUsername: 'new-username' } });
    const approval = await seed('105');
    await db.collection('recoveryGrants').insertOne({ generationId, installationId: run.installationId, userId: approval.id,
      expiresAt: new Date(Date.now() + 30_000), consumedAt: null, revokedAt: null });
    const passwordless = await seed('106');
    const onlyLocal = await seed('107');
    await map.deleteOne(onlyLocal);

    const activeAt = new Date();
    const verification = { runId: run.id, generationId, manifestSha256: run.manifestSha256,
      fingerprintSha256: run.fingerprint.sha256, reportSha256: run.verification.reportSha256 };
    const installed = db.collection('installation');
    const current = await installed.findOne({ _id: 'installation' });
    const binding = { verification, prior: { generationId: null, setup: current.setup }, rollback: {}, schemaVersion: current.schemaVersion,
      stageCompletion: run.stageCompletion };
    await db.collection('importRuns').updateOne({ _id: run._id }, { $set: { activation: binding } });
    const published = { state: 'writable', binding, activatedAt: activeAt, writesEnabledAt: activeAt };
    await installed.updateOne({ _id: 'installation' }, { $set: { activeGenerationId: generationId, 'setup.pendingAction': 'complete', migrationActivation: published } });
    const sourceHash = await hash('Synthetic old password', 10);
    const make = (sourceId, role = 'admin', requiresMfa = false, inactive = false, bcrypt = sourceHash) =>
      ({ sourceId, email: `${sourceId}@staged.example.test`, username: null, role, requiresMfa, disabled: inactive, bcrypt });
    const rows = [make('101'), make('9007199254740992', 'boardUser'), make('9007199254740993', 'boardUser', true),
      make('102', 'admin', false, true), make('103'), make('104'), make('105'), make('106', 'admin', false, false, null)];
    const owner = { uid: process.getuid(), gid: process.getgid() };
    const lease = acquireWriterDirectory(join(mongo.directory, 'writer'), owner, owner);
    const key = createSecretKey(randomBytes(32));
    const adopt = (source = rows, apply = true, expected = generationId) => adoptPlankaPasswords(db, lease, run, expected, source, apply, key);
    try {
      await assert.rejects(adopt(rows, true, randomUUID()), mismatch);
      await assert.rejects(adopt(rows.slice(1)), mismatch);
      await assert.rejects(adopt([...rows.slice(0, -1), { ...rows[0] }]), mismatch);
      await map.updateOne(passwordless, { $set: { sourceInstanceId: randomUUID() } });
      await assert.rejects(adopt(), mismatch);
      await map.updateOne(passwordless, { $set: { sourceInstanceId: run.source.instanceId } });
      assert.equal((await users.findOne(first)).localAuth.passwordVerifier, null);
      assert.deepEqual(await adopt(rows, false), { runId: run.id, generationId, eligible: 2, adopted: 0,
        alreadyConfigured: 2, disabled: 1, identityChanged: 1, pendingApproval: 1, noSupportedPassword: 1 });
      assert.equal((await users.findOne(second)).localAuth.passwordVerifier, null);
      const interrupted = new Error('Synthetic interruption after first durable update.');
      const crashingDb = { collection(name) {
        if (name !== 'users') return db.collection(name);
        return {
          find: users.find.bind(users), findOne: users.findOne.bind(users),
          async updateOne(...args) {
            assert.equal((await users.updateOne(...args)).matchedCount, 1);
            throw interrupted;
          },
        };
      } };
      await assert.rejects(adoptPlankaPasswords(crashingDb, lease, run, generationId, rows, true, key), (error) => error === interrupted);
      const savedFirst = await users.findOne(first);
      assert.equal(await createPasswordHasher(key).verify('Synthetic old password', savedFirst.localAuth.passwordVerifier,
        { generationId, accountId: first.id }), true);
      assert.equal(JSON.stringify(savedFirst).includes(sourceHash), false);
      const diagnostics = await readFile(join(mongo.directory, 'mongod.log'), 'utf8');
      assert.equal(diagnostics.includes('Slow query'), true);
      assert.equal(diagnostics.includes(savedFirst.localAuth.passwordVerifier.version), true);
      assert.equal(diagnostics.includes(sourceHash), false);
      assert.equal((await users.findOne(second)).localAuth.passwordVerifier, null);
      await users.updateOne(first, { $set: { 'localAuth.passwordVerifier': null, 'localAuth.credentialsVersion': 3 } });
      assert.equal((await adopt()).adopted, 1);
      assert.equal((await adopt()).adopted, 0);
      assert.equal((await users.findOne(second)).localAuth.mfa, 'enrollment-required');
      assert.equal((await users.findOne(second)).requiresMfaEnrollment, true);
      assert.equal((await users.findOne(admin)).localAuth.passwordVerifier.key === native.key, true);
      for (const skipped of [disabled, reset, renamed, approval, passwordless, onlyLocal]) {
        assert.equal((await users.findOne(skipped)).localAuth.passwordVerifier, null);
      }
      assert.equal((await users.findOne(first)).localAuth.passwordVerifier, null);
      assert.deepEqual((await installed.findOne({ _id: 'installation' })).migrationActivation, published);
      for (const collection of ['sessions', 'oauthArtifacts', 'trustedDevices', 'commands', 'auditEntries']) {
        assert.equal(await db.collection(collection).countDocuments({ generationId }), 0);
      }
    } finally { lease.release(); }
  }, { logAllSlowOperations: true });
});
