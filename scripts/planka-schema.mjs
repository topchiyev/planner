import { command, MigrationError } from './planka-source.mjs';

// server/db/migrations at upstream baseline c407b0773ef9e905514a4f5084c1461379f6a4d6.
export const expectedMigrations = Object.freeze([
  '20250228000022_version_2.js',
  '20250522151122_add_board_activity_log.js',
  '20250523131647_add_comments_counter.js',
  '20250603102521_canonicalize_locale_codes.js',
  '20250703122452_move_webhooks_configuration_from_environment_variable_to_ui.js',
  '20250708200908_persist_closed_state_per_card.js',
  '20250709160208_add_ability_to_link_tasks_to_cards.js',
  '20250721132312_add_ability_to_hide_completed_tasks.js',
  '20250728105713_add_legal_requirements.js',
  '20250820144730_track_storage_usage.js',
  '20250905101408_restore_toggleable_due_dates.js',
  '20250905205438_add_board_setting_to_expand_task_lists_by_default.js',
  '20250917123048_add_ability_to_configure_smtp_via_ui.js',
  '20251105104948_add_api_key_authentication.js',
  '20251121231641_rename_gin_indexes.js',
  '20260122093047_add_internal_runtime_configuration.js',
  '20260312000000_add_ability_to_display_card_ages.js',
  '20260807120000_remove_single_sign_on_support.js',
  '20260807130000_add_two_factor_authentication.js',
  '20260808120000_add_auto_logout_preference.js',
  '20260827130000_add_totp_attempt_limit.js',
  '20260917000000_add_scope_columns_to_webhook.js',
  '20260918000000_add_show_card_counter_to_boards.js',
]);

const psql = ['psql', '-X', '-w', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1'];
const connectionError =
  'Cannot read the Planka PostgreSQL migration ledger. Verify the source connection, schema, psql and read permissions.';

function connectionEnv(uri, mode) {
  const url = new URL(uri);
  const parameters = new Map([
    ['sslmode', 'PGSSLMODE'],
    ['sslrootcert', 'PGSSLROOTCERT'],
    ['sslcert', 'PGSSLCERT'],
    ['sslkey', 'PGSSLKEY'],
    ['application_name', 'PGAPPNAME'],
  ]);
  let values;
  try {
    values = {
      PGHOST: url.hostname.replace(/^\[|\]$/gu, ''),
      PGPORT: url.port || '5432',
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
      PGCONNECT_TIMEOUT: '5',
      PGSSLMODE: mode || 'prefer',
      PGSSLROOTCERT: '',
      PGSSLCERT: '',
      PGSSLKEY: '',
      PGAPPNAME: 'planner-migration-detect',
      PGOPTIONS: '',
      PGPASSFILE: '/dev/null',
    };
    const seen = new Set();
    for (const [key, value] of url.searchParams) {
      if (seen.has(key) || !parameters.has(key) || !value) throw new Error();
      seen.add(key);
      values[parameters.get(key)] = value;
    }
    if (!values.PGUSER || Object.values(values).some((value) => /[\r\n\0]/u.test(value)))
      throw new Error();
  } catch (error) {
    throw new MigrationError(
      'Planka PostgreSQL detection requires an explicit user and supported URL options (sslmode, sslrootcert, sslcert, sslkey, application_name).',
    );
  }
  return values;
}

export function postgresCommand(source, sql) {
  const { uri } = source.database;
  const mode = source.config.PGSSLMODE || '';
  if (
    mode &&
    !['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'].includes(mode)
  ) {
    throw new MigrationError('Invalid Planka PGSSLMODE.');
  }
  if (
    source.config.KNEX_REJECT_UNAUTHORIZED_SSL_CERTIFICATE === 'false' &&
    !['ssl', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey'].some((key) =>
      new URL(uri).searchParams.has(key),
    )
  ) {
    throw new MigrationError(
      'Use explicit PostgreSQL TLS settings in the Planka connection before running migration detection.',
    );
  }
  const connection = connectionEnv(uri, mode);
  if (source.composePostgres) {
    // Only the declared, already-running postgres service is used. Keep the
    // credentials off command lines by reading the fixed field list on stdin.
    const entries = Object.entries(connection);
    const setup = entries.map(([key]) => `IFS= read -r ${key} && export ${key}`).join(' && ');
    return [
      'docker',
      [
        ...source.composeArgs,
        'exec',
        '-T',
        'postgres',
        'sh',
        '-c',
        `unset PGSERVICE PGHOSTADDR && ${setup} && exec "$@"`,
        'planka-ledger',
        ...psql,
      ],
      { input: `${entries.map(([, value]) => value).join('\n')}\n${sql}` },
    ];
  }
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('PG')),
  );
  return [
    psql[0],
    psql.slice(1),
    {
      cwd: source.server || source.root,
      input: sql,
      env: { ...env, ...connection },
    },
  ];
}

export function verifySchema(source, invoke = command, { checkRestart = false } = {}) {
  const { schema } = source.database;
  if (schema && !/^[A-Za-z0-9_$]+$/u.test(schema))
    throw new MigrationError('Invalid Planka database schema.');
  const qualification = schema ? `"${schema}".` : '';
  const startupConfig = checkRestart
    ? `, 'startupConfig', (SELECT json_agg(active_users_limit IS NOT NULL) FROM ${qualification}internal_config)`
    : '';
  const sql = `BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '10s';
SELECT json_build_object(
  'schema', current_schema(),
  'migrations', (SELECT json_agg(name ORDER BY name COLLATE "C") FROM ${qualification}migration),
  'locks', (SELECT json_agg(is_locked) FROM ${qualification}migration_lock)${startupConfig}
);
ROLLBACK;
`;
  const raw = invoke(...postgresCommand(source, sql), connectionError);
  let ledger;
  try {
    ledger = JSON.parse(raw);
  } catch (error) {
    throw new MigrationError(connectionError);
  }
  if (JSON.stringify(ledger?.migrations) !== JSON.stringify(expectedMigrations)) {
    throw new MigrationError(
      'Unsupported Planka PostgreSQL migration ledger; expected Community 2.3.1.',
    );
  }
  if (JSON.stringify(ledger.locks) !== '[0]')
    throw new MigrationError(
      'The Planka PostgreSQL schema is locked or its migration lock is invalid.',
    );
  if (checkRestart && JSON.stringify(ledger.startupConfig) !== '[false]') {
    throw new MigrationError(
      'Planka restart safety cannot be verified: a persisted active-user limit is set or the source settings singleton is invalid.',
    );
  }
  return schema || ledger.schema;
}
