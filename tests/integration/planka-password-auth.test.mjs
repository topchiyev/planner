import assert from 'node:assert/strict';
import { createSecretKey, randomBytes } from 'node:crypto';
import test from 'node:test';
import { passwordChangeSchema } from '@planner/contracts';
import { nativeRecoveryAdmin, protectLastAdmin, requireSiteAdmin } from '../../apps/backend/dist/application/auth/account-policy.js';
import { createPasswordHasher, isPasswordVerifier } from '../../apps/backend/dist/application/auth/password.js';
import { createBrowserSessions } from '../../apps/backend/dist/application/auth/sessions.js';
import { accountFixture, changedPassword, password } from '../support/account-fixture.mjs';
import { withFixtureMongo } from '../support/fixture-mongo.ts';
import { publishSyntheticMigration } from '../support/migration-activation-fixture.mjs';

const shortPassword = 'été🔑';
const longEnoughPassword = '  Pä́ss🔐word  ';
// Generated with bcrypt 6.0.0 from the synthetic passwords above, using a fixed test salt.
const legacy = { version: 'planka-bcrypt-v1', hash: '$2b$10$abcdefghijklmnopqrstuu44plMRnsFGU75mYWUDNbruCJFlNo1NK' };
const legacyLongEnough = { version: 'planka-bcrypt-v1', hash: '$2b$10$abcdefghijklmnopqrstuuMOb8xE6xxewz31CU0lqFAOJlD5/dHLy' };

test('active verified import consumes legacy verifiers only for password proof; controlled change installs scrypt', { timeout: 40_000 }, async () => {
  await withFixtureMongo(async (mongo) => {
    const fixture = await accountFixture(mongo);
    const { db, installationId, generationId } = fixture;
    const users = db.collection('users');
    async function seed(tag, verifier, options) {
      const account = await fixture.seed(`${tag}@example.test`, options);
      if (!verifier) return account;
      await users.updateOne({ _id: account._id }, { $set: { 'localAuth.passwordVerifier': verifier } });
      return users.findOne({ _id: account._id });
    }
    try {
      const native = await seed('native', undefined, { role: 'admin' });
      const imported = await seed('imported', legacy, { role: 'admin' });
      const policyCompatible = await seed('compatible', legacyLongEnough);
      const disabled = await seed('disabled', legacy, { disabledAt: new Date() });
      const mfa = await seed('mfa', legacy, { requiresMfaEnrollment: true, factor: 'enrollment-required' });
      const malformed = await seed('malformed', { ...legacy, hash: legacy.hash.replace('$10$', '$31$') });
      await publishSyntheticMigration(db, { installationId, generationId, actorId: native.id });
      const installation = await db.collection('installation').findOne({});
      const now = () => new Date('2026-03-19T13:13:59.719Z');
      const key = createSecretKey(randomBytes(32));
      const sessions = createBrowserSessions(db, installationId, fixture.gate(), createPasswordHasher(), now, key);
      const login = (account, candidate = shortPassword) => sessions.login({ identifier: account.email, password: candidate });

      assert.equal(nativeRecoveryAdmin(native), true);
      assert.equal(nativeRecoveryAdmin(imported), false);
      await assert.rejects(protectLastAdmin(db, native, { action: 'availability', disabled: true }), { kind: 'lastAdmin' });
      for (const attempt of [
        [imported, 'incorrect password'], [disabled], [malformed], [{ email: 'unknown@example.test' }],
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

      const change = (session, account, currentPassword) => fixture.accountServices().changePassword(session.token, account.id,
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
      assert.deepEqual(await db.collection('installation').findOne({}), installation);
      const audits = JSON.stringify(await db.collection('auditEntries').find().toArray());
      for (const secret of [shortPassword, longEnoughPassword, password, changedPassword, legacy.hash]) {
        assert.equal(audits.includes(secret), false);
      }
    } finally { await fixture.close(); }
  });
});
