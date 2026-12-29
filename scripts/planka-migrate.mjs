import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import plannerVersion from '../server/version.js';
import { verifySchema } from './planka-schema.mjs';
import { verifyRestartEnvironment } from './planka-restart.mjs';
import {
  preflight,
  checkCleanDatabase,
  checkStorage,
  openTarget,
  targetUri,
} from './planka-preflight.mjs';
import { sourceState, setSourceRunning } from './planka-lifecycle.mjs';
import { analyze, captureSnapshot, records } from './planka-snapshot.mjs';
import { hashFile, publishMedia, stageMedia } from './planka-media.mjs';
import { commitDestination, publishRows, reserveDestination } from './planka-publish.mjs';
import { command, MigrationError, s3Storage } from './planka-source.mjs';

const fail = (message) => {
  throw new MigrationError(message);
};
const phases = ['capturing', 'verified', 'publishing', 'committed'];
const hash = (data) => createHash('sha256').update(data).digest('hex');

async function writeState(file, state) {
  const temp = `${file}.${randomUUID()}.tmp`;
  const out = await open(temp, 'wx', 0o600);
  try {
    await out.writeFile(JSON.stringify(state));
    await out.sync();
  } finally {
    await out.close();
  }
  await rename(temp, file);
  const directory = await open(path.dirname(file));
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

async function readState(file) {
  let data;
  try {
    data = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    fail(
      'No readable Planner migration journal. Do not start Planner or remove the guard until the run is inspected.',
    );
  }
  if (!phases.includes(data.phase) || !/^[a-f0-9-]{36}$/u.test(data.run))
    fail('No valid Planner migration journal.');
  return data;
}

async function acquire(file) {
  let handle;
  try {
    handle = await open(file, 'wx', 0o600);
  } catch (error) {
    fail(
      'Planner is running or another lifecycle operation owns the lock. Stop it normally or inspect the stale lock before recovering.',
    );
  }
  try {
    await handle.writeFile(`${process.pid}\n`);
  } finally {
    await handle.close();
  }
  return () => rm(file);
}

async function acknowledgedMedia(bundle) {
  const file = bundle.config.PLANKA_MISSING_MEDIA_MANIFEST;
  if (!file) return [];
  if (!path.isAbsolute(file)) fail('Set an absolute path for the missing Planka media manifest.');
  let keys;
  try {
    keys = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    fail('Cannot read the missing Planka media manifest.');
  }
  if (
    !Array.isArray(keys) ||
    !keys.length ||
    new Set(keys).size !== keys.length ||
    keys.some((key) => typeof key !== 'string')
  )
    fail('Use a nonempty JSON array of unique missing Planka media keys.');
  return keys.sort();
}

async function fingerprint(bundle, source, missing) {
  const settings = (config) =>
    Object.fromEntries(
      Object.entries(config)
        .filter(([key]) => /^(S3_|BASE_URL$|PORT$|TERMS_)/u.test(key))
        .sort(),
    );
  const fileSecret = async (config, locate) => {
    if (config.S3_SECRET_ACCESS_KEY || !config.S3_SECRET_ACCESS_KEY__FILE) return '';
    return (await readFile(locate(config.S3_SECRET_ACCESS_KEY__FILE), 'utf8')).split(
      /\r?\n/u,
      1,
    )[0];
  };
  return hash(
    JSON.stringify([
      bundle.server,
      await targetUri(bundle),
      settings(bundle.config),
      await fileSecret(bundle.config, (p) => path.resolve(bundle.server, p)),
      ...(missing.length ? [missing] : []),
      source.method,
      ...(source.pauseSource ? ['compose-pause'] : []),
      source.root,
      source.file,
      source.unit,
      source.database,
      source.storage,
      settings(source.config),
      await fileSecret(source.config, source.fileSecret || ((p) => path.resolve(source.server, p))),
    ]),
  );
}

async function healthy(url, expectedVersion, attempts, signal) {
  let endpoint;
  try {
    endpoint = new URL(`${url.href.replace(/\/+$/u, '')}/api/bootstrap`);
  } catch (error) {
    return false;
  }
  for (let i = 0; i < attempts; i += 1) {
    signal.throwIfAborted();
    try {
      const response = await fetch(endpoint, {
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(2_000)]),
      });
      if (
        response.ok &&
        response.headers.get('content-type')?.startsWith('application/json') &&
        (await response.json())?.item?.version === expectedVersion
      )
        return true;
      await response.body?.cancel().catch(() => {});
    } catch (error) {
      /* Do not expose request diagnostics. */
    }
    if (i + 1 < attempts) await delay(1000, undefined, { signal });
  }
  return false;
}

function verifySource(source) {
  verifyRestartEnvironment(source);
  return verifySchema(source, undefined, { checkRestart: !source.pauseSource });
}

async function startPublished(bundle, source, state, directory, signal) {
  verifySource(source);
  setSourceRunning(source, state.sourceId, true);
  const plannerUrl = new URL(bundle.config.BASE_URL);
  // BASE_URL's prefix is stripped by the reverse proxy, not by Sails.
  const plannerLocal = new URL(`http://127.0.0.1:${bundle.config.PORT || 1337}/`);
  const unit = bundle.config.PLANNER_MIGRATION_SYSTEMD_UNIT;
  const plannerReady = await healthy(plannerLocal, plannerVersion, 1, signal);
  if (!plannerReady && unit) {
    if (!/^planner(?:-[A-Za-z0-9_-]+)?\.service$/u.test(unit))
      fail('Select a dedicated Planner systemd service.');
    const cwd = command(
      'systemctl',
      ['show', '--property=WorkingDirectory', '--value', '--', unit],
      {},
      'Cannot inspect the Planner service.',
    ).trim();
    if (!cwd || path.resolve(cwd) !== path.resolve(bundle.root))
      fail('The Planner systemd service must use this bundle as WorkingDirectory.');
    command(
      'systemctl',
      ['start', '--', unit],
      { timeout: 45_000 },
      'The import is committed but Planner systemd startup failed. Check the service and use --start-only.',
    );
  } else if (!plannerReady) {
    const log = await open(path.join(directory, 'planner-start.log'), 'a', 0o600);
    try {
      const child = spawn(path.join(bundle.root, 'run.sh'), [], {
        cwd: bundle.root,
        env: { ...process.env, ...bundle.config },
        detached: true,
        stdio: ['ignore', log.fd, log.fd],
      });
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });
      child.unref();
    } finally {
      await log.close();
    }
  }
  const statuses = await Promise.all([
    healthy(source.url, '2.3.1', 25, signal),
    healthy(plannerUrl, plannerVersion, 25, signal),
    healthy(plannerLocal, plannerVersion, 25, signal),
  ]);
  if (!statuses.every(Boolean))
    fail(
      'The import is committed but an endpoint is not ready. Check both services and use --start-only; do not reimport.',
    );
  return { source: source.url.href, planner: plannerUrl.href };
}

// The receipt binds this policy to one verified capture, not to a reusable flag.
export function projectPolicy(state, privateProjects, acknowledgement) {
  const receipt = hash(
    JSON.stringify([
      'unified-projects-v1',
      state.run,
      state.fingerprint,
      state.snapshot,
      privateProjects,
    ]),
  );
  if (state.phase !== 'verified') {
    if (
      !Number.isSafeInteger(privateProjects) ||
      privateProjects < 0 ||
      state.privateProjects !== privateProjects ||
      state.projectPolicy !== receipt
    )
      fail(
        'Missing or incompatible project access approval. Do not start Planner; follow the legacy journal recovery procedure.',
      );
  } else if (privateProjects && acknowledgement !== receipt) {
    fail(
      `Formerly private Planka projects: ${privateProjects}. All Planner administrators will have full project read access. No publication has begun. After review, use --resume --acknowledge-admin-access ${receipt} or --abort.`,
    );
  }
  if (acknowledgement !== undefined && (!privateProjects || acknowledgement !== receipt))
    fail('The administrator access acknowledgement does not match this capture.');
  return receipt;
}

async function confirmCommitted(bundle, directory, state, acknowledgement) {
  const receipt = projectPolicy(state, state.privateProjects, acknowledgement);
  const { client, db } = await openTarget(bundle);
  try {
    const guard = await db.collection('planner_import_guard').findOne({
      _id: 'main',
      run: state.run,
      committed: true,
      projectPolicy: receipt,
    });
    if (!guard) fail('No matching committed Planner database import.');
    await writeState(path.join(directory, 'committed'), { run: state.run });
  } finally {
    await client.close();
  }
}

export async function publish(
  bundle,
  source,
  directory,
  stateFile,
  state,
  signal,
  acknowledgement,
) {
  const snapshotFile = path.join(directory, 'planka-snapshot.ndjson');
  const mediaFile = path.join(directory, 'media-inventory.json');
  if (
    (await hashFile(snapshotFile)).sha256 !== state.snapshot ||
    (await hashFile(mediaFile)).sha256 !== state.media
  )
    fail('Verified staging files changed; do not start Planner.');
  const snapshot = await analyze(records(snapshotFile));
  const receipt = projectPolicy(state, snapshot.privateProjects, acknowledgement);
  const items = JSON.parse(await readFile(mediaFile, 'utf8'));
  const target = s3Storage(bundle.config) || {
    type: 'bind',
    source: path.join(bundle.server, 'data'),
  };
  const { client, db } = await openTarget(bundle);
  try {
    if (state.phase === 'verified') {
      await checkStorage(bundle, source);
      await checkCleanDatabase(db);
      state.privateProjects = snapshot.privateProjects;
      state.projectPolicy = receipt;
      state.phase = 'publishing';
      await writeState(stateFile, state);
    }
    await reserveDestination(db, state, checkCleanDatabase);
    signal.throwIfAborted();
    await publishRows(db, snapshotFile, snapshot, signal);
    await publishMedia(bundle, target, directory, items, signal);
    // Both projection passes read the file again. Do not commit if the approved
    // source was replaced during publication, even if those passes agreed.
    if ((await hashFile(snapshotFile)).sha256 !== state.snapshot)
      fail('Verified staging files changed; do not start Planner.');
    signal.throwIfAborted();
    await commitDestination(db, state);
    state.phase = 'committed';
    await writeState(stateFile, state);
  } finally {
    await client.close();
  }
}

export async function migrate(bundle, source, action, signal, acknowledgement) {
  const directory = path.join(bundle.server, '.planner-migration');
  const stateFile = path.join(directory, 'state.json');
  const lock = path.join(bundle.server, '.planner-lifecycle.lock');
  const missing = await acknowledgedMedia(bundle);
  const stamp = await fingerprint(bundle, source, missing);
  if (action === 'start-only') {
    const journal = await readState(stateFile);
    if (journal.phase !== 'committed')
      fail(
        `The import is ${journal.phase}, not committed. Use --resume to publish verified staging.`,
      );
    if (journal.fingerprint !== stamp)
      fail('Source or destination settings differ from the committed journal.');
    if (journal.sourceId !== sourceState(source).id)
      fail('The declared Planka service differs from the committed journal.');
    await confirmCommitted(bundle, directory, journal);
    return startPublished(bundle, source, journal, directory, signal);
  }
  const release = await acquire(lock);
  let state;
  let released = false;
  try {
    if (action === 'migrate') {
      const schema = verifySource(source);
      await preflight(bundle, source);
      const initial = sourceState(source);
      if (source.pauseSource && !initial.running)
        fail('Start the declared Planka container normally before using pause mode.');
      await mkdir(directory, { mode: 0o700 });
      state = {
        phase: 'capturing',
        run: randomUUID(),
        fingerprint: stamp,
        sourceId: initial.id,
        priorRunning: initial.running,
      };
      await writeState(stateFile, state);
      signal.throwIfAborted();
      setSourceRunning(source, state.sourceId, false);
      const snapshotFile = path.join(directory, 'planka-snapshot.ndjson');
      const comparison = path.join(directory, 'source-check.ndjson');
      await captureSnapshot(source, schema, snapshotFile, signal);
      const snapshot = await analyze(records(snapshotFile));
      const items = await stageMedia(
        source,
        state.sourceId,
        directory,
        snapshot.files,
        signal,
        missing,
      );
      if (missing.length) {
        await writeState(path.join(directory, 'acknowledged-missing-media.json'), missing);
        console.error(
          `Preserving records for ${missing.length} acknowledged missing Planka media files. Their contents are unavailable.`,
        );
      }
      await captureSnapshot(source, schema, comparison, signal);
      state.snapshot = (await hashFile(snapshotFile)).sha256;
      const captured = sourceState(source);
      if (
        (await hashFile(comparison)).sha256 !== state.snapshot ||
        captured.id !== state.sourceId ||
        captured.running ||
        (source.pauseSource && !captured.paused)
      )
        fail('Planka data or running state changed during capture.');
      await rm(comparison);
      const mediaFile = path.join(directory, 'media-inventory.json');
      await writeState(mediaFile, items);
      state.media = (await hashFile(mediaFile)).sha256;
      state.phase = 'verified';
      await writeState(stateFile, state);
      if (source.pauseSource) setSourceRunning(source, state.sourceId, true);
    } else {
      state = await readState(stateFile);
      if (state.fingerprint !== stamp || state.sourceId !== sourceState(source).id)
        fail('Source or destination settings differ from the migration journal.');
    }
    if (action === 'abort') {
      if (!['capturing', 'verified'].includes(state.phase))
        fail('Publication has begun. Use --resume, not --abort.');
      if (state.priorRunning && !sourceState(source).running) {
        verifySource(source);
        setSourceRunning(source, state.sourceId, true);
      }
      await rm(directory, { recursive: true });
      return null;
    }
    if (state.phase === 'capturing')
      fail(
        'Capture did not finish. Use --abort to recover the source and discard the incomplete staging run.',
      );
    if (state.phase !== 'committed')
      await publish(bundle, source, directory, stateFile, state, signal, acknowledgement);
    // A crash between committing MongoDB and publishing the local sentinel is
    // recoverable from the committed, fingerprint-bound journal, without recopy.
    await confirmCommitted(bundle, directory, state, acknowledgement);
    await release();
    released = true;
    return await startPublished(bundle, source, state, directory, signal);
  } catch (error) {
    if (state?.priorRunning && !released) {
      try {
        if (!sourceState(source).running) {
          verifySource(source);
          setSourceRunning(source, state.sourceId, true);
        }
      } catch (restartError) {
        fail(
          'Migration paused. Planka could not be safely restarted automatically. Inspect the source and use the documented recovery procedure.',
        );
      }
    }
    if (error instanceof MigrationError) throw error;
    fail(
      'Migration paused before completing this operation. Use the documented journal recovery; raw diagnostics are not shown.',
    );
  } finally {
    if (!released) await release();
  }
}
