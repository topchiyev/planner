import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

export class MigrationError extends Error {}

const fail = (message) => {
  throw new MigrationError(message);
};
const version = '2.3.1';
const defaults = ['/app/planka', '/opt/planka'];
const composeNames = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];
const marker = `${process.platform}-${process.arch} ${process.versions.modules}`;

function fileExists(file) {
  try {
    return statSync(file).isFile();
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
}

function directoryExists(file) {
  try {
    return statSync(file).isDirectory();
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
}

function absolute(value, variable) {
  if (!path.isAbsolute(value)) fail(`${variable} must be an absolute path.`);
  return value;
}

export function command(executable, args, options, message) {
  const result = spawnSync(executable, args, {
    timeout: 20_000,
    ...options,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  // Child errors and output can include interpolated configuration or credentials.
  if (result.error || result.status !== 0) fail(message);
  return result.stdout;
}

export function plannerBundle(root, parseEnv, environment) {
  const server = path.join(root, 'server');
  const required = ['run.sh', 'server/app.js', 'server/.planner-build', 'server/views/index.ejs'];
  if (
    Number(process.versions.node.split('.')[0]) < 24 ||
    required.some((name) => !fileExists(path.join(root, name))) ||
    !directoryExists(path.join(server, 'node_modules')) ||
    !directoryExists(path.join(server, 'public/assets')) ||
    readFileSync(path.join(server, '.planner-build'), 'utf8').trim() !== marker
  ) {
    fail(
      'No usable Planner bundle for this Node.js runtime. Run ./build.sh in the Planner bundle.',
    );
  }
  const file = path.join(server, '.env');
  const config = {
    ...(fileExists(file) ? parseEnv(readFileSync(file, 'utf8')) : {}),
    ...environment,
  };
  if (!config.BASE_URL || (!config.MONGODB_URI && !config.MONGODB_URI__FILE)) {
    fail('Configure Planner BASE_URL and MONGODB_URI (or MONGODB_URI__FILE) before migration.');
  }
  return { root, server, config };
}

export function s3Storage(config) {
  if (!config.S3_REGION && !config.S3_ENDPOINT) return null;
  if (!config.S3_BUCKET) fail('Configured S3 storage requires a bucket.');
  return { type: 's3', bucket: config.S3_BUCKET };
}

export function sourceCandidate(env, roots = defaults) {
  if (env.PLANKA_ROOT && env.PLANKA_COMPOSE_FILE) {
    fail('Set only one of PLANKA_ROOT and PLANKA_COMPOSE_FILE.');
  }
  if (env.PLANKA_COMPOSE_FILE) {
    const file = absolute(env.PLANKA_COMPOSE_FILE, 'PLANKA_COMPOSE_FILE');
    if (!fileExists(file)) fail('The PLANKA_COMPOSE_FILE is not a readable file.');
    return { method: 'compose', root: path.dirname(file), file };
  }
  const directories = env.PLANKA_ROOT ? [absolute(env.PLANKA_ROOT, 'PLANKA_ROOT')] : roots;
  const candidates = new Map();
  for (const directory of directories) {
    if (!directoryExists(directory)) continue;
    const root = realpathSync(directory);
    if (
      ['server/.env', 'server/app.js', 'server/db/knexfile.js'].every((file) =>
        fileExists(path.join(root, file)),
      )
    ) {
      candidates.set(`native:${root}`, { method: 'native', root });
    }
    for (const name of composeNames) {
      const file = path.join(root, name);
      if (fileExists(file)) candidates.set(`compose:${file}`, { method: 'compose', root, file });
    }
  }
  if (candidates.size > 1)
    fail('Multiple Planka candidates found. Select one with PLANKA_ROOT or PLANKA_COMPOSE_FILE.');
  if (!candidates.size)
    fail(
      'No Planka installation at the declared path or standard paths. Set PLANKA_ROOT or PLANKA_COMPOSE_FILE.',
    );
  return candidates.values().next().value;
}

function secret(env, name, locate) {
  if (env[name]) return env[name];
  if (!env[`${name}__FILE`]) return undefined;
  try {
    return readFileSync(locate(env[`${name}__FILE`]), 'utf8')
      .split('\n', 1)[0]
      .replaceAll('\r', '');
  } catch (error) {
    fail(`Could not read the declared Planka ${name}__FILE.`);
  }
  return undefined;
}

function sourceDatabase(env, locate) {
  let uri = secret(env, 'DATABASE_URL', locate);
  const placeholder = '${DATABASE_PASSWORD}';
  if (uri?.includes(placeholder)) {
    const password = secret(env, 'DATABASE_PASSWORD', locate);
    if (!password)
      fail(
        'Set the Planka DATABASE_PASSWORD or DATABASE_PASSWORD__FILE for its DATABASE_URL placeholder.',
      );
    uri = uri.replaceAll(placeholder, () => encodeURIComponent(password));
  }
  let url;
  try {
    url = new URL(uri);
  } catch (error) {
    fail('Configure a valid Planka PostgreSQL DATABASE_URL.');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.pathname.slice(1) ||
    /[\r\n\0]/u.test(uri) ||
    url.hash
  )
    fail('Configure a valid Planka PostgreSQL DATABASE_URL with an explicit database.');
  const schemas = env.DATABASE_SCHEMA ? env.DATABASE_SCHEMA.split(',') : [];
  if (schemas.some((schema) => !/^[A-Za-z0-9_$]+$/u.test(schema)))
    fail('Invalid Planka DATABASE_SCHEMA identifier.');
  if (env.PGOPTIONS)
    fail('Set Planka DATABASE_SCHEMA rather than PGOPTIONS before migration detection.');
  return { uri, host: url.hostname, schema: schemas[0] };
}

function baseUrl(config) {
  try {
    const url = new URL(config.BASE_URL);
    if (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    )
      return url;
  } catch (error) {
    /* Credentials or other configuration must not enter diagnostics. */
  }
  return fail('Configure one valid Planka BASE_URL without embedded credentials.');
}

export function detectSource(env, parseEnv, { invoke = command, roots = defaults } = {}) {
  const candidate = sourceCandidate(env, roots);
  if (candidate.method === 'native') {
    const server = path.join(candidate.root, 'server');
    const versionFile = path.join(server, 'version.js');
    if (
      !fileExists(versionFile) ||
      !/^module\.exports\s*=\s*(['"])2\.3\.1\1;?\s*$/u.test(readFileSync(versionFile, 'utf8'))
    ) {
      fail(`The native source must be Planka Community ${version}.`);
    }
    const unit = env.PLANKA_SYSTEMD_UNIT;
    if (!unit || !/^planka(?:-[A-Za-z0-9_-]+)?\.service$/u.test(unit)) {
      fail(
        'Set PLANKA_SYSTEMD_UNIT to the dedicated native Planka service (planka.service or planka-<name>.service).',
      );
    }
    const cwd = invoke(
      'systemctl',
      ['show', '--property=WorkingDirectory', '--value', '--', unit],
      {},
      'Cannot inspect the declared Planka service.',
    ).trim();
    if (!cwd || !directoryExists(cwd) || realpathSync(cwd) !== server) {
      fail(
        'The declared Planka service must use the detected Planka server directory as WorkingDirectory.',
      );
    }
    const config = { ...parseEnv(readFileSync(path.join(server, '.env'), 'utf8')) };
    // Planner's environment is deliberately not inherited by the source. Only
    // these explicitly source-prefixed overrides are consulted for detection.
    let changedDatabaseSettings = false;
    for (const key of [
      'DATABASE_URL',
      'DATABASE_URL__FILE',
      'DATABASE_PASSWORD',
      'DATABASE_PASSWORD__FILE',
      'DATABASE_SCHEMA',
    ]) {
      if (Object.hasOwn(env, `PLANKA_${key}`)) {
        changedDatabaseSettings ||= env[`PLANKA_${key}`] !== config[key];
        config[key] = env[`PLANKA_${key}`];
      }
    }
    return {
      ...candidate,
      server,
      config,
      changedDatabaseSettings,
      unit,
      url: baseUrl(config),
      database: sourceDatabase(config, (file) => path.resolve(server, file)),
      storage: s3Storage(config) || { type: 'bind', source: path.join(server, 'data') },
    };
  }

  const args = ['compose', '--project-directory', candidate.root, '-f', candidate.file];
  let compose;
  try {
    compose = JSON.parse(
      invoke(
        'docker',
        [...args, 'config', '--format', 'json'],
        {},
        'Cannot read the declared Planka Compose configuration.',
      ),
    );
  } catch (error) {
    fail('Cannot read the declared Planka Compose configuration.');
  }
  const app = compose.services?.planka;
  if (
    !app ||
    !/^ghcr\.io\/plankanban\/planka(?::2\.3\.1(?:@sha256:[a-f0-9]{64})?|@sha256:[a-f0-9]{64})$/u.test(
      app.image || '',
    ) ||
    app.build
  ) {
    fail(`The Compose planka service must name the official ${version} image explicitly.`);
  }
  if (app.image.includes('@sha256:')) {
    const [image] = JSON.parse(
      invoke(
        'docker',
        ['image', 'inspect', app.image],
        {},
        'Cannot verify the declared Planka image digest.',
      ),
    );
    const reference = app.image.replace(':2.3.1@', '@');
    if (
      !image?.RepoDigests?.includes(reference) ||
      image.Config?.Labels?.['org.opencontainers.image.version'] !== version
    )
      fail(`The declared official Planka image digest is not installed as version ${version}.`);
  }
  const config = app.environment || {};
  const locate = (file) => {
    const declaration = app.secrets?.find((entry) => {
      const target = entry.target || entry.source;
      return file === (path.isAbsolute(target) ? target : `/run/secrets/${target}`);
    });
    const hostFile = declaration && compose.secrets?.[declaration.source]?.file;
    if (hostFile) return path.resolve(candidate.root, hostFile);
    // Upstream also supports explicitly bind-mounted secret files.
    const binding = app.volumes?.find(({ type, target }) => type === 'bind' && target === file);
    if (binding) return path.resolve(candidate.root, binding.source);
    return fail(
      'Planka Compose secret files must be declared file secrets or exact file bind mounts.',
    );
  };
  const database = sourceDatabase(config, locate);
  const storage = s3Storage(config) || app.volumes?.find(({ target }) => target === '/app/data');
  if (
    !storage ||
    !['bind', 'volume', 's3'].includes(storage.type) ||
    (storage.type !== 's3' && !storage.source)
  )
    fail('Declare the Planka Compose /app/data bind mount or named volume.');
  const terms = app.volumes?.find(({ target }) => target === '/app/terms/custom');
  return {
    ...candidate,
    composeArgs: args,
    expectedImage: app.image,
    pauseSource: env.PLANKA_COMPOSE_PAUSE === '1',
    config,
    url: baseUrl(config),
    database,
    storage:
      storage.type === 'volume'
        ? { ...storage, volumeName: compose.volumes?.[storage.source]?.name }
        : storage,
    fileSecret: locate,
    termsMount: terms?.type === 'volume' ? compose.volumes?.[terms.source]?.name : terms?.source,
    publishedPorts: (app.ports || [])
      .filter(({ protocol }) => !protocol || protocol === 'tcp')
      .map(({ published }) => published),
    composePostgres: database.host === 'postgres' && Boolean(compose.services.postgres),
  };
}
