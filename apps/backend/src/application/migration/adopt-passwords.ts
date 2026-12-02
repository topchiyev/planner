import type { KeyObject } from 'node:crypto';
import type { Db } from 'mongodb';
import { legacyPublicId, workspaceKey } from '../../storage/identity.js';
import { readInstallation, requireCurrentSchema } from '../../storage/schema.js';
import { accountIdentity, nativeRecoveryAdmin } from '../auth/account-policy.js';
import { accounts } from '../auth/accounts.js';
import { isPlankaBcryptHash, sealPlankaPasswordVerifier, type PlankaPasswordVerifier } from '../auth/password.js';
import type { WriterLease } from '../command-gate/writer-lease.js';
import { commands, durable } from '../command-journal/records.js';
import type { ImportRun } from './checkpoint.js';
import { inspectMigrationCutover } from './cutover.js';
import { MigrationError } from './manifest.js';
import { maximumCredentialRows, type PlankaCredentialRow } from './planka-credential-source.js';
import type { ImportMap } from './staged-records.js';

function conflict() {
  return new MigrationError('credential-adoption', 'The capture does not match the selected writable import, or a security transition is pending.');
}

export async function assertPlankaPasswordTarget(db: Db, run: ImportRun, expectedGeneration: string) {
  const installed = await readInstallation(db, run.installationId);
  requireCurrentSchema(installed);
  const cutover = await inspectMigrationCutover(db, installed);
  const active = cutover?.binding.verification;
  const { generationId } = run;
  if (cutover?.state !== 'writable' || installed.restoration !== undefined || installed.activeGenerationId !== generationId
      || generationId !== expectedGeneration || active?.runId !== run.id || active.generationId !== generationId
      || run.state !== 'verified' || !run.stageCompletion || run.source.release !== '2.3.1'
      || run.manifestSha256 !== active.manifestSha256) throw conflict();
  return generationId;
}

export async function adoptPlankaPasswords(db: Db, writer: WriterLease, run: ImportRun, expectedGeneration: string,
  source: PlankaCredentialRow[], apply: boolean, installationKey: KeyObject) {
  writer.assertHeld();
  const generationId = await assertPlankaPasswordTarget(db, run, expectedGeneration);
  const map = db.collection<ImportMap>('importIds');
  const scope = { generationId, entity: 'user_account' as const };
  const sourceIds = new Set(source.map((row) => row.sourceId));
  if (sourceIds.size !== source.length || source.length > maximumCredentialRows
      || await map.countDocuments(scope, { limit: maximumCredentialRows + 1 }) !== sourceIds.size) throw conflict();

  const result = { runId: run.id, generationId, eligible: 0, adopted: 0, alreadyConfigured: 0, disabled: 0,
    pendingApproval: 0, identityChanged: 0, noSupportedPassword: 0 };
  const changes: { id: string; revision: number; role: PlankaCredentialRow['role']; identity: ReturnType<typeof accountIdentity>;
    requiresMfa: boolean; verifier: PlankaPasswordVerifier }[] = [];
  const users = accounts(db);
  if (await commands(db).findOne({ generationId, status: { $in: ['building', 'prepared'] } }, { projection: { _id: 1 } })
      || await users.findOne({ generationId, $or: [{ accountChange: { $exists: true } }, { 'localAuth.factorAudit': { $exists: true } }] },
        { projection: { _id: 1 } })) throw conflict();
  let hasRecoveryAdmin = false;
  for await (const user of users.find({ generationId, role: 'admin', disabledAt: { $type: 'null' },
    'localAuth.passwordVerifier.version': 'scrypt-v1' })) {
    if (nativeRecoveryAdmin(user) && user._id === workspaceKey(generationId, user.id)) { hasRecoveryAdmin = true; break; }
  }
  if (!hasRecoveryAdmin) throw conflict();

  const time = new Date();
  for (const row of source) {
    const id = legacyPublicId(run.source.instanceId, 'user_account', row.sourceId);
    const key = { _id: workspaceKey(generationId, id), id, generationId };
    if (!await map.findOne({ ...scope, ...key, sourceInstanceId: run.source.instanceId, sourceId: row.sourceId }, { projection: { _id: 1 } })) throw conflict();
    const user = await users.findOne(key);
    if (!user || !user.localAuth || !Number.isSafeInteger(user.revision) || user.revision < 1 || user.revision >= Number.MAX_SAFE_INTEGER) throw conflict();
    if (row.disabled || user.disabledAt !== null) { result.disabled++; continue; }
    if (user.localAuth.credentialsVersion !== 1 || user.localAuth.passwordVerifier !== null || 'factor' in user.localAuth) {
      result.alreadyConfigured++;
      continue;
    }
    const identity = accountIdentity(row.email, row.username);
    if (user.normalizedEmail !== identity.normalizedEmail || user.normalizedUsername !== identity.normalizedUsername || user.role !== row.role) {
      result.identityChanged++;
      continue;
    }
    if (user.requiresMfaEnrollment !== row.requiresMfa || user.localAuth.mfa !== (row.requiresMfa ? 'enrollment-required' : 'none')) throw conflict();
    if (await db.collection('recoveryGrants').findOne({ generationId, installationId: run.installationId, userId: id,
      expiresAt: { $gt: time }, consumedAt: { $type: 'null' }, revokedAt: { $type: 'null' } }, { projection: { _id: 1 } })) {
      result.pendingApproval++;
      continue;
    }
    if (!isPlankaBcryptHash(row.bcrypt)) { result.noSupportedPassword++; continue; }
    const verifier = sealPlankaPasswordVerifier(installationKey, { generationId, accountId: id }, row.bcrypt);
    changes.push({ id, revision: user.revision, identity, role: row.role, requiresMfa: row.requiresMfa, verifier });
  }

  result.eligible = changes.length;
  if (!apply) return result;
  for (const { id, revision, identity, role, requiresMfa, verifier } of changes) {
    writer.assertHeld();
    const updated = await users.updateOne({ _id: workspaceKey(generationId, id), id, generationId, revision, role,
      normalizedEmail: identity.normalizedEmail, normalizedUsername: identity.normalizedUsername,
      disabledAt: { $type: 'null' }, accountChange: { $exists: false }, requiresMfaEnrollment: requiresMfa,
      'localAuth.passwordVerifier': { $type: 'null' }, 'localAuth.credentialsVersion': 1, 'localAuth.factor': { $exists: false },
      'localAuth.factorAudit': { $exists: false }, 'localAuth.mfa': requiresMfa ? 'enrollment-required' : 'none' },
    { $set: { 'localAuth.passwordVerifier': verifier, 'localAuth.credentialsVersion': 2 }, $inc: { revision: 1 } }, durable);
    if (updated.matchedCount !== 1) throw conflict();
    result.adopted++;
  }
  return result;
}
