import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseEnv } from 'node:util';
import { detectSource, plannerBundle, sourceCandidate } from './planka-source.mjs';
import { expectedMigrations, verifySchema } from './planka-schema.mjs';

function fixture(t) {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'planner-source-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return {
    root,
    file(name, contents = '') {
      const file = path.join(root, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, contents);
      return file;
    },
  };
}

function native(t) {
  const f = fixture(t);
  f.file('server/app.js');
  f.file('server/db/knexfile.js');
  f.file('server/version.js', "module.exports = '2.3.1';\n");
  f.file(
    'server/.env',
    'DATABASE_URL=postgresql://planka:${DATABASE_PASSWORD}@localhost/planka\nDATABASE_PASSWORD__FILE=pg-secret\nBASE_URL=http://localhost:3000\nDATABASE_SCHEMA=planka,public\n',
  );
  f.file('server/pg-secret', 'not#a password\nsecond line');
  return f;
}

const ledger = (migrations = expectedMigrations, locks = [0]) =>
  JSON.stringify({ schema: 'public', migrations, locks });

test('detects only the explicitly declared native bundle and follows its declared secret', (t) => {
  const f = native(t);
  const source = detectSource(
    {
      PLANKA_ROOT: f.root,
      PLANKA_SYSTEMD_UNIT: 'planka-test.service',
      DATABASE_URL: 'postgresql://wrong/target',
    },
    parseEnv,
    {
      invoke(bin, args) {
        assert.equal(bin, 'systemctl');
        assert.deepEqual(args, [
          'show',
          '--property=WorkingDirectory',
          '--value',
          '--',
          'planka-test.service',
        ]);
        return `${f.root}/server\n`;
      },
    },
  );
  assert.equal(source.method, 'native');
  assert.equal(source.database.uri, 'postgresql://planka:not%23a%20password@localhost/planka');
  assert.equal(source.database.schema, 'planka');
  assert.equal(source.storage.source, path.join(f.root, 'server/data'));
  assert.throws(
    () => detectSource({ PLANKA_ROOT: f.root, PLANKA_SYSTEMD_UNIT: 'planner.service' }, parseEnv),
    /dedicated native Planka/,
  );
  assert.throws(
    () =>
      detectSource({ PLANKA_ROOT: f.root, PLANKA_SYSTEMD_UNIT: 'planka.service' }, parseEnv, {
        invoke: () => f.root,
      }),
    /WorkingDirectory/,
  );
  f.file('server/version.js', 'throw new Error("do not execute source config");');
  assert.throws(
    () => detectSource({ PLANKA_ROOT: f.root }, parseEnv),
    /must be Planka Community 2\.3\.1/,
  );
});

test('accepts the declared official digest only with matching local origin and version', (t) => {
  const f = fixture(t);
  const compose = f.file('compose.yml');
  const digest = `ghcr.io/plankanban/planka@sha256:${'a'.repeat(64)}`;
  const read = (label, repos) => (cmd, args) => {
    assert.equal(cmd, 'docker');
    if (args[0] === 'image') {
      assert.deepEqual(args, ['image', 'inspect', digest]);
      return JSON.stringify([
        { RepoDigests: repos, Config: { Labels: { 'org.opencontainers.image.version': label } } },
      ]);
    }
    return JSON.stringify({
      services: {
        planka: {
          image: digest,
          environment: {
            BASE_URL: 'https://example.invalid',
            DATABASE_URL: 'postgres://test@localhost/source',
          },
          volumes: [{ type: 'bind', target: '/app/data', source: '/fixture/data' }],
        },
      },
    });
  };
  const env = { PLANKA_COMPOSE_FILE: compose, PLANKA_COMPOSE_PAUSE: '1' };
  assert.equal(detectSource(env, parseEnv, { invoke: read('2.3.1', [digest]) }).pauseSource, true);
  assert.throws(
    () => detectSource(env, parseEnv, { invoke: read('2.3.2', [digest]) }),
    /not installed as version/,
  );
  assert.throws(
    () => detectSource(env, parseEnv, { invoke: read('2.3.1', []) }),
    /not installed as version/,
  );
});

test('does not scan nested or unrelated directories and refuses ambiguous declarations', (t) => {
  const f = native(t);
  const unrelated = fixture(t);
  unrelated.file('nested/compose.yaml');
  assert.throws(() => sourceCandidate({}, [unrelated.root]), /No Planka installation/);
  assert.throws(
    () => sourceCandidate({ PLANKA_ROOT: unrelated.root }, [f.root]),
    /No Planka installation/,
  );
  const compose = f.file('compose.yml');
  assert.throws(() => sourceCandidate({}, [f.root]), /Multiple Planka candidates/);
  assert.throws(
    () => sourceCandidate({ PLANKA_ROOT: f.root, PLANKA_COMPOSE_FILE: compose }),
    /Set only one/,
  );
  assert.throws(() => sourceCandidate({ PLANKA_ROOT: '.' }), /absolute/);
  assert.equal(sourceCandidate({ PLANKA_COMPOSE_FILE: compose }).file, compose);
});

test('resolves the declared Compose storage, service and secrets without exposing credentials in arguments', (t) => {
  const f = fixture(t);
  const compose = f.file('compose.yml');
  f.file('credentials/url', 'postgres://planka:fixture-secret@postgres/planka\n');
  const source = detectSource({ PLANKA_COMPOSE_FILE: compose }, parseEnv, {
    invoke(cmd, args) {
      assert.equal(cmd, 'docker');
      assert.deepEqual(args, [
        'compose',
        '--project-directory',
        f.root,
        '-f',
        compose,
        'config',
        '--format',
        'json',
      ]);
      return JSON.stringify({
        services: {
          planka: {
            image: 'ghcr.io/plankanban/planka:2.3.1',
            environment: {
              DATABASE_URL__FILE: '/run/secrets/db',
              BASE_URL: 'http://localhost:3000',
            },
            volumes: [{ type: 'volume', target: '/app/data', source: 'data' }],
            secrets: [{ source: 'db' }],
          },
          postgres: {},
        },
        secrets: { db: { file: 'credentials/url' } },
      });
    },
  });
  assert.equal(source.storage.source, 'data');
  assert.equal(source.composePostgres, true);
  assert.equal(
    verifySchema(source, (cmd, args, options) => {
      assert.equal(cmd, 'docker');
      assert.deepEqual(args.slice(5, 9), ['exec', '-T', 'postgres', 'sh']);
      assert.ok(!args.join(' ').includes('fixture-secret'));
      assert.match(options.input, /^postgres\n5432\nplanka\nfixture-secret\nplanka\n/u);
      assert.match(options.input, /REPEATABLE READ READ ONLY/u);
      return ledger();
    }),
    'public',
  );
  assert.throws(
    () =>
      detectSource({ PLANKA_COMPOSE_FILE: compose }, parseEnv, {
        invoke: () =>
          JSON.stringify({ services: { planka: { image: 'ghcr.io/plankanban/planka:latest' } } }),
      }),
    /official 2\.3\.1 image/,
  );
});

test('rejects unsupported, locked and unreadable migration ledgers without printing their contents', (t) => {
  const f = native(t);
  const source = {
    method: 'native',
    root: f.root,
    config: {},
    database: { uri: 'postgres://user:fixture-secret@localhost/planka', schema: 'planka' },
  };
  assert.equal(
    verifySchema(source, (cmd, args, options) => {
      assert.equal(cmd, 'psql');
      assert.ok(!args.join(' ').includes('fixture-secret'));
      assert.match(options.input, /"planka"\.migration_lock/u);
      assert.equal(options.env.PGDATABASE, 'planka');
      assert.equal(options.env.PGPASSWORD, 'fixture-secret');
      return ledger();
    }),
    'planka',
  );
  assert.throws(
    () => verifySchema(source, () => ledger(expectedMigrations.slice(1))),
    /Unsupported Planka/,
  );
  assert.throws(
    () => verifySchema(source, () => ledger([...expectedMigrations, 'extra.js'])),
    /Unsupported Planka/,
  );
  assert.throws(() => verifySchema(source, () => ledger(expectedMigrations, [1])), /locked/);
  assert.throws(
    () => verifySchema(source, () => 'fixture-secret'),
    (error) => /Cannot read/.test(error.message) && !error.message.includes('fixture-secret'),
  );
});

test('requires the native build in the selected Planner bundle and reads its configuration as data', (t) => {
  const f = fixture(t);
  assert.throws(() => plannerBundle(f.root, parseEnv, {}), /No usable Planner bundle/);
  f.file('run.sh');
  f.file('server/app.js');
  f.file('server/views/index.ejs');
  f.file('server/public/assets/.fixture');
  f.file('server/node_modules/.fixture');
  f.file(
    'server/.planner-build',
    `${process.platform}-${process.arch} ${process.versions.modules}\n`,
  );
  f.file('server/.env', 'BASE_URL=http://localhost:1337');
  assert.throws(() => plannerBundle(f.root, parseEnv, {}), /Configure Planner/);
  assert.equal(
    plannerBundle(f.root, parseEnv, { MONGODB_URI: 'mongodb://localhost/planner' }).server,
    path.join(f.root, 'server'),
  );
});
