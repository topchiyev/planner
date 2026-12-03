import { command, MigrationError } from './planka-source.mjs';

// Upstream server/start.sh runs db/init.js and seeds/default.js on each start.
const startupKeys = [
  'DEFAULT_ADMIN_EMAIL',
  'DEFAULT_ADMIN_EMAIL__FILE',
  'ACTIVE_USERS_LIMIT',
  'ACTIVE_USERS_LIMIT__FILE',
  'STORAGE_LIMIT',
  'STORAGE_LIMIT__FILE',
];
const databaseKeys = [
  'DATABASE_URL',
  'DATABASE_URL__FILE',
  'DATABASE_PASSWORD',
  'DATABASE_PASSWORD__FILE',
  'DATABASE_SCHEMA',
  'PGOPTIONS',
];
const refusal =
  'Planka startup can modify source accounts or quotas. Remove the startup overrides through the normal Planka administration process before attempting migration.';
const unverified =
  'Cannot verify the effective Planka startup environment. Confirm the declared service and remove uninspectable startup environment sources before migration.';

function fail(message) {
  throw new MigrationError(message);
}

export function verifyRestartEnvironment(source, invoke = command) {
  if (!source.pauseSource && startupKeys.some((key) => source.config[key])) fail(refusal);
  if (source.method === 'compose') {
    const ids = invoke(
      'docker',
      [...source.composeArgs, 'ps', '-a', '-q', 'planka'],
      {},
      unverified,
    )
      .trim()
      .split(/\s+/u);
    if (ids.length !== 1 || !/^[a-f0-9]{12,64}$/u.test(ids[0])) fail(unverified);
    let env;
    try {
      env = JSON.parse(
        invoke(
          'docker',
          ['inspect', '--type', 'container', '--format', '{{json .Config.Env}}', '--', ids[0]],
          {},
          unverified,
        ),
      );
    } catch (error) {
      fail(unverified);
    }
    if (!Array.isArray(env) || env.some((value) => typeof value !== 'string')) fail(unverified);
    if (
      !source.pauseSource &&
      env.some((entry) =>
        startupKeys.some((key) => entry.startsWith(`${key}=`) && entry.length > key.length + 1),
      )
    )
      fail(refusal);
    if (
      databaseKeys.some((key) => {
        const matches = env.filter((entry) => entry.startsWith(`${key}=`));
        return (
          matches.length > 1 ||
          (matches[0]?.slice(key.length + 1) || '') !== (source.config[key] || '')
        );
      })
    )
      fail(
        'Planka Compose database settings differ from the existing container. Use its current configuration.',
      );
    return;
  }
  if (source.method !== 'native' || source.changedDatabaseSettings) fail(unverified);
  const properties = ['Environment', 'EnvironmentFiles', 'PassEnvironment', 'PAMName'];
  const raw = invoke(
    'systemctl',
    ['show', `--property=${properties.join(',')}`, '--', source.unit],
    {},
    unverified,
  );
  const settings = new Map(
    raw
      .trimEnd()
      .split('\n')
      .map((entry) => {
        const separator = entry.indexOf('=');
        return [entry.slice(0, separator), entry.slice(separator + 1)];
      }),
  );
  // Do not parse arbitrary systemd environment files or PAM/manager state.
  // Overrides can be moved into Planka's own server/.env if needed.
  if (
    properties.some((key) => !settings.has(key)) ||
    properties.slice(1).some((key) => settings.get(key))
  )
    fail(unverified);
  const environment = settings.get('Environment');
  if (startupKeys.some((key) => environment.includes(`${key}=`))) fail(refusal);
  if (databaseKeys.some((key) => environment.includes(`${key}=`))) fail(unverified);
}
