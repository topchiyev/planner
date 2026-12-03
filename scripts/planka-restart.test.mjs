import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { verifyRestartEnvironment } from './planka-restart.mjs';
import { expectedMigrations, verifySchema } from './planka-schema.mjs';

const compose = {
  method: 'compose',
  composeArgs: ['compose', '-f', '/fixture/compose.yaml'],
  config: {},
};
const id = '0123456789ab';
const native = { method: 'native', unit: 'planka-fixture.service', config: {} };
const unit = (environment = '', files = '') =>
  `Environment=${environment}\nEnvironmentFiles=${files}\nPassEnvironment=\nPAMName=\n`;

test('refuses declared Planka seed options before inspecting the service and redacts values', () => {
  for (const key of [
    'DEFAULT_ADMIN_EMAIL',
    'DEFAULT_ADMIN_EMAIL__FILE',
    'STORAGE_LIMIT',
    'ACTIVE_USERS_LIMIT',
  ]) {
    assert.throws(
      () =>
        verifyRestartEnvironment({ ...compose, config: { [key]: 'do-not-log' } }, () => {
          assert.fail('source already disqualified');
        }),
      (error) => /startup can modify/.test(error.message) && !error.message.includes('do-not-log'),
    );
  }
});

test('reads only the selected Compose container; refuses older seed settings or database drift', () => {
  const inspect = (env) => (bin, args) => {
    assert.equal(bin, 'docker');
    if (args[0] === 'compose') {
      assert.deepEqual(args, [...compose.composeArgs, 'ps', '-a', '-q', 'planka']);
      return `${id}\n`;
    }
    assert.deepEqual(args, [
      'inspect',
      '--type',
      'container',
      '--format',
      '{{json .Config.Env}}',
      '--',
      id,
    ]);
    return JSON.stringify(env);
  };
  verifyRestartEnvironment(compose, inspect(['UNRELATED=fixture']));
  const pausing = {
    ...compose,
    pauseSource: true,
    config: { DEFAULT_ADMIN_EMAIL: 'admin@example.invalid' },
  };
  verifyRestartEnvironment(pausing, inspect(['DEFAULT_ADMIN_EMAIL=admin@example.invalid']));
  assert.throws(
    () => verifyRestartEnvironment(pausing, inspect(['DATABASE_URL=mismatch'])),
    /settings differ/,
  );
  assert.throws(
    () => verifyRestartEnvironment(compose, inspect(['DEFAULT_ADMIN_EMAIL=admin@example.invalid'])),
    /startup can modify/,
  );
  assert.throws(
    () => verifyRestartEnvironment(compose, inspect(['DATABASE_URL=secret-mismatch'])),
    (error) => /settings differ/.test(error.message) && !error.message.includes('secret-mismatch'),
  );
  assert.throws(() => verifyRestartEnvironment(compose, () => `${id}\n${id}\n`), /Cannot verify/);
});

test('refuses uninspectable native service environments and explicit restart-time writes', () => {
  verifyRestartEnvironment(native, (bin, args) => {
    assert.equal(bin, 'systemctl');
    assert.equal(args.at(-1), native.unit);
    return unit();
  });
  assert.throws(
    () => verifyRestartEnvironment(native, () => unit('', '/private/env')),
    /Cannot verify/,
  );
  assert.throws(
    () => verifyRestartEnvironment(native, () => unit('ACTIVE_USERS_LIMIT=3')),
    /startup can modify/,
  );
  assert.throws(
    () => verifyRestartEnvironment(native, () => unit('DATABASE_URL=secret')),
    /Cannot verify/,
  );
  assert.throws(
    () => verifyRestartEnvironment({ ...native, changedDatabaseSettings: true }, () => unit()),
    /Cannot verify/,
  );
});

test('checks the persisted active-user limit without emitting its value and refuses missing or ambiguous state', () => {
  const source = {
    ...native,
    root: '/',
    database: { uri: 'postgres://user@localhost/planka', schema: 'planka' },
  };
  const read = (startupConfig) => (_bin, _args, options) => {
    assert.match(options.input, /READ ONLY/u);
    assert.match(options.input, /active_users_limit IS NOT NULL\) FROM "planka"\.internal_config/u);
    return JSON.stringify({ migrations: expectedMigrations, locks: [0], startupConfig });
  };
  assert.equal(verifySchema(source, read([false]), { checkRestart: true }), 'planka');
  for (const state of [[true], [false, false], null]) {
    assert.throws(
      () => verifySchema(source, read(state), { checkRestart: true }),
      /persisted active-user limit/,
    );
  }
});
