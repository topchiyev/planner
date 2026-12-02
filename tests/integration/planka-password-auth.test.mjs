import assert from 'node:assert/strict';
import { createSecretKey, randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import test from 'node:test';
import { passwordChangeSchema, profileUpdateSchema } from '@planner/contracts';
import { Secret, TOTP } from 'otpauth';
import { createAccountCredentials } from '../../apps/backend/dist/application/auth/account-credentials.js';
import { createAccountDirectory } from '../../apps/backend/dist/application/auth/account-directory.js';
import { nativeRecoveryAdmin, protectLastAdmin, requireSiteAdmin } from '../../apps/backend/dist/application/auth/account-policy.js';
import { createMfaManagement } from '../../apps/backend/dist/application/auth/mfa-management.js';
import { createPasswordHasher, isPasswordVerifier, isPlankaPasswordVerifier, sealPlankaPasswordVerifier } from '../../apps/backend/dist/application/auth/password.js';
import { createBrowserSessions } from '../../apps/backend/dist/application/auth/sessions.js';
import { acquireWriterDirectory } from '../../apps/backend/dist/application/command-gate/writer-lease.js';
import { enableMigrationWrites } from '../../apps/backend/dist/application/migration/cutover.js';
import { accountFixture, changedPassword, password } from '../support/account-fixture.mjs';
import { withFixtureMongo } from '../support/fixture-mongo.ts';
import { publishSyntheticMigration } from '../support/migration-activation-fixture.mjs';

const shortPassword = 'été🔑';
const longEnoughPassword = '  Pä́ss🔐word  ';
// Generated with bcrypt 6.0.0 from the synthetic passwords above, using a fixed test salt.
const legacy = '$2b$10$abcdefghijklmnopqrstuu44plMRnsFGU75mYWUDNbruCJFlNo1NK';
const legacyLongEnough = '$2b$10$abcdefghijklmnopqrstuuMOb8xE6xxewz31CU0lqFAOJlD5/dHLy';

test('active verified import consumes legacy verifiers only for password proof; controlled change installs scrypt', { timeout: 40_000 }, async () => {
  await withFixtureMongo(async (mongo) => {
    const fixture = await accountFixture(mongo);
    const { db, installationId, generationId } = fixture;
    const users = db.collection('users');
    const key = createSecretKey(randomBytes(32));
    const seal = (account, hash, origin = account.generationId) =>
      sealPlankaPasswordVerifier(key, { accountId: account.id, generationId: origin }, hash);
    async function seed(tag, verifierFor, options) {
      const account = await fixture.seed(`${tag}@example.test`, options);
      if (!verifierFor) return account;
      await users.updateOne({ _id: account._id }, { $set: { 'localAuth.passwordVerifier': verifierFor(account) } });
      return users.findOne({ _id: account._id });
    }
    try {
      const native = await seed('native', undefined, { role: 'admin' });
      const sealed = (account) => seal(account, legacy);
      const imported = await seed('imported', sealed, { role: 'admin' });
      assert.equal(isPlankaPasswordVerifier(imported.localAuth.passwordVerifier), true);
      assert.equal(JSON.stringify(imported.localAuth).includes(legacy), false);
      const policyCompatible = await seed('compatible', (account) => seal(account, legacyLongEnough));
      const disabled = await seed('disabled', sealed, { disabledAt: new Date() });
      const mfa = await seed('mfa', sealed, { requiresMfaEnrollment: true, factor: 'enrollment-required' });
      const malformed = await seed('malformed', (account) => ({ ...sealed(account), data: 'ab' }));
      const tampered = await seed('tampered', (account) => {
        const envelope = sealed(account);
        return { ...envelope, tag: (envelope.tag[0] === '0' ? '1' : '0') + envelope.tag.slice(1) };
      });
      const movedAccount = await seed('moved-account', () => imported.localAuth.passwordVerifier);
      const movedGeneration = await seed('moved-generation', (account) => seal(account, legacy, randomUUID()));
      const runId = await publishSyntheticMigration(db, { installationId, generationId, actorId: native.id });
      await fixture.close();
      const owner = { uid: process.getuid(), gid: process.getgid() };
      const lease = acquireWriterDirectory(join(fixture.directory, 'writer'), owner, owner);
      try { await enableMigrationWrites(db, lease, installationId, runId); } finally { lease.release(); }
      await fixture.reboot();
      const installation = await db.collection('installation').findOne({});
      const now = () => new Date('2026-03-19T13:13:59.719Z');
      const gate = fixture.gate();
      const hasher = createPasswordHasher(key);
      const sessions = createBrowserSessions(db, installationId, gate, hasher, now, key);
      const directory = createAccountDirectory(db, installationId, gate, hasher, now);
      const credentials = createAccountCredentials(db, installationId, gate, hasher, now);
      const factors = createMfaManagement(db, installationId, gate, key, hasher, now);
      const login = (account, candidate = shortPassword) => sessions.login({ identifier: account.email, password: candidate });

      assert.equal(nativeRecoveryAdmin(native), true);
      assert.equal(nativeRecoveryAdmin(imported), false);
      await assert.rejects(protectLastAdmin(db, native, { action: 'availability', disabled: true }), { kind: 'lastAdmin' });
      for (const attempt of [
        [imported, 'incorrect password'], [disabled], [malformed], [tampered], [movedAccount], [movedGeneration],
        [{ email: 'unknown@example.test' }],
      ]) assert.deepEqual(await login(...attempt), { status: 'invalid' });
      assert.equal(await db.collection('sessions').countDocuments({}), 0);

      const restricted = await login(mfa);
      assert.equal(restricted.status, 'enrollment-required');
      assert.equal(typeof restricted.enrollmentId, 'string');
      assert.equal(restricted.token, undefined);
      assert.equal(await db.collection('sessions').countDocuments({}), 0);
      const proof = await db.collection('recoveryGrants').findOne({ kind: 'mfa-enrollment' });
      assert.equal(proof.userId, mfa.id);
      assert.equal(proof.source, 'password');
      assert.deepEqual(await users.findOne({ _id: mfa._id }), mfa);
      const access = { enrollmentId: restricted.enrollmentId };
      const enrollment = await factors.begin(access);
      const totp = new TOTP({ secret: Secret.fromBase32(enrollment.secret) });
      const issued = await factors.confirm(access, totp.generate({ timestamp: now().getTime() }));
      const challenge = await login(mfa);
      assert.equal(challenge.status, 'challenge-required');
      const verified = await sessions.verifyMfa({ challengeId: challenge.challengeId, recoveryCode: issued.recoveryCodes[0] });
      const renew = (candidate) => factors.renew(verified.token, { password: candidate, recoveryCode: issued.recoveryCodes[1] });
      assert.equal(await renew('bad password'), null);
      assert.equal((await renew(shortPassword)).recoveryCodes.length, 10);

      const signedIn = await login(imported);
      assert.equal(signedIn.status, 'authenticated');
      assert.equal((await sessions.read(signedIn.token)).account.id, imported.id);
      assert.doesNotThrow(() => requireSiteAdmin(imported));
      assert.equal((await login(policyCompatible, longEnoughPassword)).status, 'authenticated');
      assert.deepEqual(await users.findOne({ _id: imported._id }), imported);
      assert.deepEqual(await users.findOne({ _id: policyCompatible._id }), policyCompatible);
      const oldNative = await login(native, password);
      assert.equal(oldNative.status, 'authenticated');
      assert.deepEqual(await users.findOne({ _id: native._id }), native);

      assert.deepEqual(await db.collection('installation').findOne({}), installation);
      const updateUsername = (currentPassword) => directory.updateProfile(signedIn.token, imported.id, randomUUID(),
        profileUpdateSchema.parse({ revision: imported.revision, username: 'legacy-user', currentPassword }));
      await assert.rejects(updateUsername('bad password'), { kind: 'password' });
      await updateUsername(shortPassword);
      assert.equal((await users.findOne({ _id: imported._id })).normalizedUsername, 'legacy-user');
      const afterProfile = await db.collection('installation').findOne({});

      const change = (session, account, currentPassword) => credentials.changePassword(session.token, account.id,
        passwordChangeSchema.parse({ currentPassword, password: changedPassword }));
      await assert.rejects(change(signedIn, imported, 'bad password'), { kind: 'password' });
      await change(signedIn, imported, shortPassword);
      const changed = await users.findOne({ _id: imported._id });
      assert.equal(isPasswordVerifier(changed.localAuth.passwordVerifier), true);
      assert.equal(changed.localAuth.credentialsVersion, imported.localAuth.credentialsVersion + 1);
      assert.equal(nativeRecoveryAdmin(changed), true);
      assert.equal(await sessions.read(signedIn.token), null);
      assert.deepEqual(await login(imported), { status: 'invalid' });
      assert.equal((await login(imported, changedPassword)).status, 'authenticated');

      await change(oldNative, native, password);
      assert.equal(await sessions.read(oldNative.token), null);
      assert.deepEqual(await login(native, password), { status: 'invalid' });
      assert.equal((await login(native, changedPassword)).status, 'authenticated');
      assert.deepEqual(await db.collection('installation').findOne({}), afterProfile);
      const audits = JSON.stringify(await db.collection('auditEntries').find().toArray());
      for (const secret of [shortPassword, longEnoughPassword, password, changedPassword, legacy, legacyLongEnough]) {
        assert.equal(audits.includes(secret), false);
      }
    } finally { await fixture.close(); }
  });
});
