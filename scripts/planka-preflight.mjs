import { createRequire } from 'node:module';
import { access, constants, lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { command, MigrationError, s3Storage } from './planka-source.mjs';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const fail = (message) => {
  throw new MigrationError(message);
};
const blockedOptions = [
  'DEFAULT_ADMIN_EMAIL',
  'DEFAULT_ADMIN_PASSWORD',
  'DEFAULT_ADMIN_PASSWORD__FILE',
  'DEFAULT_ADMIN_NAME',
  'DEFAULT_ADMIN_USERNAME',
  'STORAGE_LIMIT',
  'ACTIVE_USERS_LIMIT',
  'DEMO_MODE',
];

async function stat(file) {
  try {
    return await lstat(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function canonical(file) {
  if (await stat(file)) return realpath(file);
  return path.join(await canonical(path.dirname(file)), path.basename(file));
}

function inside(parent, child) {
  const relative = path.relative(parent, child);
  return (
    relative === '' ||
    (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`))
  );
}

function publishedUrl(config, label) {
  try {
    const url = new URL(config.BASE_URL);
    if (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      !config.BASE_URL.includes(',')
    )
      return url;
  } catch (error) {
    /* No URL values in diagnostics. */
  }
  return fail(`Configure one valid ${label} BASE_URL without embedded credentials.`);
}

function portNumber(value) {
  if (
    !/^\d+$/u.test(`${value}`) ||
    !Number.isInteger(Number(value)) ||
    Number(value) < 1 ||
    Number(value) > 65535
  ) {
    fail('Configure a fixed numeric TCP application port for each installation.');
  }
  return Number(value);
}

function bindProbe(port, host) {
  return new Promise((resolve, reject) => {
    const server = createServer((socket) => socket.destroy());
    server.once('error', reject);
    server.listen({ port, host, exclusive: true }, () =>
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      }),
    );
  });
}

async function checkPortAvailable(port) {
  try {
    try {
      await bindProbe(port, '::');
    } catch (error) {
      if (!['EADDRNOTAVAIL', 'EAFNOSUPPORT', 'EPROTONOSUPPORT'].includes(error.code)) throw error;
    }
    await bindProbe(port, '0.0.0.0');
    // A wildcard can coexist with a specific address already bound on macOS.
    const addresses = new Set(
      Object.entries(networkInterfaces()).flatMap(([iface, interfaces]) =>
        interfaces.map(({ address, scopeid }) => (scopeid ? `${address}%${iface}` : address)),
      ),
    );
    for (const address of addresses) await bindProbe(port, address);
  } catch (error) {
    fail(
      'The Planner listener port is already occupied or unavailable. Stop Planner or select a different port.',
    );
  }
}

export async function checkEndpoints(bundle, source, probe = checkPortAvailable) {
  const url = publishedUrl(bundle.config, 'Planner');
  const planka = publishedUrl(source.config, 'Planka');
  const mount = (value) => value.pathname.replace(/\/+$/u, '');
  const plannerMount = mount(url);
  const plankaMount = mount(planka);
  if (
    url.hostname === planka.hostname &&
    (plannerMount === plankaMount ||
      plannerMount.startsWith(`${plankaMount}/`) ||
      plankaMount.startsWith(`${plannerMount}/`))
  ) {
    fail(
      'Planner and Planka would share an endpoint or overlap browser cookie paths. Use a distinct hostname or nonoverlapping paths.',
    );
  }
  if (
    (await stat(path.join(bundle.server, 'config/local.js'))) ||
    Object.keys(bundle.config).some((key) => /^sails_/iu.test(key))
  ) {
    fail(
      'Remove local Sails listener overrides; migration preflight requires the standard Planner runner configuration.',
    );
  }
  const port = portNumber(bundle.config.PORT || '1337');
  const sourcePorts =
    source.method === 'compose' ? source.publishedPorts || [] : [source.config.PORT || '1337'];
  if (sourcePorts.some((candidate) => portNumber(candidate) === port)) {
    fail('Planner and Planka would use the same TCP listener port. Set a distinct Planner PORT.');
  }
  await probe(port);
  return { port, url };
}

async function assertEmptyDirectory(file, root = true) {
  const info = await stat(file);
  if (!info) return;
  if (!info.isDirectory() || info.isSymbolicLink())
    fail('Planner file storage contains an existing file or an unsafe entry.');
  for (const entry of await readdir(file, { withFileTypes: true })) {
    const child = path.join(file, entry.name);
    if (root && entry.name === '.gitkeep' && entry.isFile()) {
      const marker = await stat(child);
      if (marker?.isFile() && marker.size === 0 && marker.nlink === 1) continue;
    }
    if (!entry.isDirectory() || entry.isSymbolicLink())
      fail('Planner file storage contains an existing file or an unsafe entry.');
    await assertEmptyDirectory(child, false);
  }
}

function dockerVolume(source, invoke) {
  const name = source.storage.volumeName;
  if (!name || !/^[\w][\w.-]+$/u.test(name))
    fail(
      'Cannot determine the declared Planka named volume. Use the existing Compose project configuration.',
    );
  const message = 'Cannot verify the declared Planka volume is an independent local Docker volume.';
  let volume;
  try {
    [volume] = JSON.parse(invoke('docker', ['volume', 'inspect', '--', name], {}, message));
  } catch (error) {
    fail(message);
  }
  if (
    volume?.Name !== name ||
    volume.Driver !== 'local' ||
    Object.keys(volume.Options || {}).length ||
    !path.isAbsolute(volume.Mountpoint || '')
  )
    fail(message);
  return volume.Mountpoint;
}

async function assertEmptyBucket(bundle, bucket) {
  const { S3Client, ListObjectsV2Command } = require('@aws-sdk/client-s3');
  const env = bundle.config;
  let secret = env.S3_SECRET_ACCESS_KEY;
  let client;
  try {
    if (!secret && env.S3_SECRET_ACCESS_KEY__FILE)
      secret = (await readFile(env.S3_SECRET_ACCESS_KEY__FILE, 'utf8')).split(/\r?\n/u, 1)[0];
    if (!env.S3_ACCESS_KEY_ID || !secret) throw new Error();
    if (env.S3_ENDPOINT) {
      const url = new URL(env.S3_ENDPOINT);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.hash ||
        url.search
      )
        throw new Error();
    }
    client = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION || 'eu-central-1',
      maxAttempts: 1,
      forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
      credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: secret },
    });
    const result = await client.send(new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 1 }), {
      abortSignal: AbortSignal.timeout(8_000),
    });
    if (
      result.Contents?.length ||
      result.KeyCount ||
      result.IsTruncated ||
      result.CommonPrefixes?.length
    ) {
      fail('Planner S3 storage contains existing objects. Use an empty dedicated bucket.');
    }
    if (result.KeyCount !== 0 && !Array.isArray(result.Contents)) throw new Error();
  } catch (error) {
    if (error instanceof MigrationError) throw error;
    fail(
      'Cannot verify Planner S3 storage is empty. Check the configured bucket, credentials and list permission.',
    );
  } finally {
    client?.destroy();
  }
}

export async function checkStorage(
  bundle,
  source,
  { invoke = command, emptyBucket = assertEmptyBucket } = {},
) {
  const sourceStorage = source.storage;
  const targetStorage = s3Storage(bundle.config) || {
    type: 'bind',
    source: path.join(bundle.server, 'data'),
  };
  if (targetStorage.type === 's3') {
    // Bucket aliases and endpoint DNS may make distinct URLs reach the same
    // namespace. Require a distinct bucket name rather than comparing URLs.
    if (sourceStorage.type === 's3' && targetStorage.bucket === sourceStorage.bucket) {
      fail(
        'Planka and Planner must use independent writable storage; select a separate Planner S3 bucket name.',
      );
    }
    await emptyBucket(bundle, targetStorage.bucket);
  } else {
    const dest = await canonical(targetStorage.source);
    if (sourceStorage.type !== 's3') {
      const sourcePath =
        sourceStorage.type === 'volume' ? dockerVolume(source, invoke) : sourceStorage.source;
      const from = await canonical(sourcePath);
      if (inside(from, dest) || inside(dest, from))
        fail(
          'Planka and Planner must use independent writable storage; their local paths overlap.',
        );
      const [fromInfo, destInfo] = await Promise.all([stat(from), stat(dest)]);
      if (fromInfo && destInfo && fromInfo.dev === destInfo.dev && fromInfo.ino === destInfo.ino) {
        fail(
          'Planka and Planner must use independent writable storage; their local paths identify the same directory.',
        );
      }
    }
    await assertEmptyDirectory(targetStorage.source);
    await access(
      (await stat(targetStorage.source)) ? targetStorage.source : bundle.server,
      constants.W_OK,
    );
  }
  return targetStorage;
}

export async function checkCleanDatabase(db) {
  const { seedDefaults, workspaceCollections } = require('./db/schema');
  const { Long } = require('mongodb');
  const defaults = seedDefaults();
  for (const collection of await db.listCollections().toArray()) {
    const { name, type, options } = collection;
    if (
      type !== 'collection' ||
      Object.keys(options || {}).length ||
      (!Object.hasOwn(defaults, name) && !workspaceCollections.includes(name))
    ) {
      fail(
        'Planner database contains unexpected collections or migration state. Use a dedicated clean database.',
      );
    }
    const documents = await db
      .collection(name)
      .find({}, { promoteLongs: false })
      .limit(2)
      .toArray();
    if (!documents.length) continue;
    if (!Object.hasOwn(defaults, name) || documents.length !== 1)
      fail(
        'Planner database contains existing accounts or workspace data. Use a clean destination.',
      );
    const doc = documents[0];
    const { _id, user_limit_revision: revision, ...values } = doc;
    if (
      _id !== (name === 'planner_sequence' ? 'main' : '1') ||
      (revision !== undefined &&
        (name !== 'internal_config' || !Number.isSafeInteger(revision) || revision < 0)) ||
      Object.keys(values).length !== Object.keys(defaults[name]).length ||
      !Object.entries(defaults[name]).every(([key, value]) => {
        if (value instanceof Date)
          return values[key] instanceof Date && !Number.isNaN(values[key].getTime());
        if (Long.isLong(value)) return Long.isLong(values[key]) && value.equals(values[key]);
        return Object.hasOwn(values, key) && values[key] === value;
      })
    ) {
      fail(
        'Planner database contains modified settings, sequence or storage state. Use a clean destination.',
      );
    }
  }
}

export async function targetUri(bundle) {
  const { config } = bundle;
  return (
    config.MONGODB_URI ||
    (await readFile(path.resolve(bundle.server, config.MONGODB_URI__FILE), 'utf8')).split(
      /\r?\n/u,
      1,
    )[0]
  );
}

export async function openTarget(bundle) {
  const { MongoClient } = require('mongodb');
  let client;
  try {
    const uri = await targetUri(bundle);
    if (!/^mongodb(?:\+srv)?:\/\/[^/]+\/[^/?]+(?:\?|$)/u.test(uri)) throw new Error();
    client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000, readPreference: 'primary' });
    await client.connect();
    const db = client.db();
    if (['admin', 'local', 'config'].includes(db.databaseName)) throw new Error();
    const hello = await db.command({ hello: 1 });
    if (!hello.setName || !hello.isWritablePrimary)
      fail('Planner destination must be a MongoDB replica set with a writable primary.');
    return { client, db };
  } catch (error) {
    await client?.close();
    if (error instanceof MigrationError) throw error;
    fail(
      'Cannot verify the Planner MongoDB destination. Check the connection, explicit database and read permissions.',
    );
  }
}

async function checkMongo(bundle) {
  const { client, db } = await openTarget(bundle);
  try {
    await checkCleanDatabase(db);
  } finally {
    await client.close();
  }
}

export async function preflight(
  bundle,
  source,
  { endpoints = checkEndpoints, storage = checkStorage, mongo = checkMongo } = {},
) {
  if (await stat(path.join(bundle.server, '.planner-migration')))
    fail('A prior Planner migration guard exists. Do not reimport into this destination.');
  for (const key of blockedOptions) {
    if (bundle.config[key] && (key !== 'DEMO_MODE' || bundle.config[key] === 'true')) {
      fail(`Remove Planner ${key} before migration; it can override imported state.`);
    }
  }
  await endpoints(bundle, source);
  await storage(bundle, source);
  await mongo(bundle);
}
