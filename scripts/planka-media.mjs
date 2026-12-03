import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { access, copyFile, lstat, mkdir, readFile, readdir, rename } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { command, MigrationError } from './planka-source.mjs';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const {
  S3Client,
  ListObjectsV2Command,
  GetObjectCommand,
  PutObjectCommand,
} = require('@aws-sdk/client-s3');
const { Upload } = require('@aws-sdk/lib-storage');
const mime = require('mime-types');
const fail = (message) => {
  throw new MigrationError(message);
};
const exists = async (file) =>
  access(file).then(
    () => true,
    (e) => {
      if (e.code === 'ENOENT') return false;
      throw e;
    },
  );

function segments(key) {
  const parts = key.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || /[\\\0\r\n]/u.test(part)))
    fail('Invalid Planka media key.');
  return parts;
}

async function checksum(stream) {
  const hash = createHash('sha256');
  let size = 0n;
  for await (const bytes of stream) {
    hash.update(bytes);
    size += BigInt(bytes.length);
  }
  return { sha256: hash.digest('hex'), size: size.toString() };
}
export async function hashFile(file) {
  return checksum(createReadStream(file));
}

async function inventory(root, prefix = '', result = []) {
  const stat = await lstat(root);
  if (!stat.isDirectory()) fail('Planka media includes a symlink or unsupported entry.');
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name);
    const key = prefix ? `${prefix}/${entry.name}` : entry.name;
    segments(key);
    if (entry.isDirectory()) await inventory(file, key, result);
    else if (entry.isFile()) result.push({ key, ...(await hashFile(file)) });
    else fail('Planka media includes a symlink or unsupported entry.');
  }
  return prefix ? result : result.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

function match(a, b) {
  return a && b && a.size === b.size && a.sha256 === b.sha256;
}

async function copyTree(source, target) {
  const before = await inventory(source);
  for (const { key } of before) {
    const to = path.join(target, ...segments(key));
    await mkdir(path.dirname(to), { recursive: true, mode: 0o700 });
    await copyFile(path.join(source, ...segments(key)), to);
  }
  if (
    JSON.stringify(before) !== JSON.stringify(await inventory(target)) ||
    JSON.stringify(before) !== JSON.stringify(await inventory(source))
  ) {
    fail('Planka file checksums changed while copying.');
  }
  return before;
}

function dockerCopy(id, relative, destination) {
  command(
    'docker',
    ['cp', `${id}:${relative}/.`, destination],
    { timeout: 3_600_000 },
    'Cannot copy the declared Planka container storage.',
  );
}

async function s3(config, locate) {
  let secret = config.S3_SECRET_ACCESS_KEY;
  if (!secret && config.S3_SECRET_ACCESS_KEY__FILE)
    secret = (await readFile(locate(config.S3_SECRET_ACCESS_KEY__FILE), 'utf8')).split(
      /\r?\n/u,
      1,
    )[0];
  if (!secret || !config.S3_ACCESS_KEY_ID)
    fail('Configured migration S3 credentials are unavailable.');
  if (config.S3_ENDPOINT) {
    const endpoint = new URL(config.S3_ENDPOINT);
    if (
      !['http:', 'https:'].includes(endpoint.protocol) ||
      endpoint.username ||
      endpoint.password ||
      endpoint.hash ||
      endpoint.search
    )
      fail('Invalid S3 endpoint configuration.');
  }
  return new S3Client({
    endpoint: config.S3_ENDPOINT,
    region: config.S3_REGION || 'eu-central-1',
    forcePathStyle: config.S3_FORCE_PATH_STYLE === 'true',
    requestChecksumCalculation: config.S3_REQUEST_CHECKSUM_CALCULATION,
    credentials: { accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: secret },
  });
}

async function* list(client, Bucket, signal) {
  let token;
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket, ContinuationToken: token }), {
      abortSignal: signal,
    });
    yield* page.Contents || [];
    if (!page.IsTruncated) return;
    if (!page.NextContinuationToken || token === page.NextContinuationToken)
      fail('S3 did not provide a valid continuation token.');
    token = page.NextContinuationToken;
  } while (token);
}

async function copyS3ToDisk(source, directory, signal) {
  const client = await s3(
    source.config,
    source.fileSecret || ((p) => path.resolve(source.server, p)),
  );
  const Bucket = source.storage.bucket;
  const outputs = [];
  try {
    for await (const { Key, ETag, Size } of list(client, Bucket, signal)) {
      const destination = path.join(directory, ...segments(Key));
      await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
      const { Body, ContentType } = await client.send(
        new GetObjectCommand({ Bucket, Key, IfMatch: ETag }),
        { abortSignal: signal },
      );
      await pipeline(Body, createWriteStream(destination, { flags: 'wx', mode: 0o600 }), {
        signal,
      });
      const result = await hashFile(destination);
      if (BigInt(result.size) !== BigInt(Size))
        fail('Planka S3 object length changed during copy.');
      const check = await client.send(new GetObjectCommand({ Bucket, Key, IfMatch: ETag }), {
        abortSignal: signal,
      });
      if (!match(result, await checksum(check.Body)))
        fail('Planka S3 object checksum changed during copy.');
      outputs.push({ key: Key, ...result, etag: ETag, contentType: ContentType || null });
    }
    const verification = new Map();
    for await (const entry of list(client, Bucket, signal)) verification.set(entry.Key, entry.ETag);
    if (
      outputs.length !== verification.size ||
      outputs.some((item) => verification.get(item.key) !== item.etag)
    )
      fail('Planka S3 inventory changed during copy.');
    return outputs;
  } finally {
    client.destroy();
  }
}

export async function stageMedia(source, sourceId, directory, required, signal, acknowledged = []) {
  const output = path.join(directory, 'media');
  await mkdir(output, { mode: 0o700 });
  let items;
  if (source.storage.type === 's3') items = await copyS3ToDisk(source, output, signal);
  else if (source.method === 'compose') {
    dockerCopy(sourceId, '/app/data', output);
    items = await inventory(output);
    const verification = path.join(directory, 'media-check');
    await mkdir(verification, { mode: 0o700 });
    dockerCopy(sourceId, '/app/data', verification);
    if (JSON.stringify(items) !== JSON.stringify(await inventory(verification)))
      fail('Planka container file checksums do not match.');
    const { rm } = await import('node:fs/promises');
    await rm(verification, { recursive: true });
  } else if (await exists(source.storage.source))
    items = await copyTree(source.storage.source, output);
  else items = [];
  const byKey = new Map(items.map((item) => [item.key.normalize('NFC'), item]));
  if (byKey.size !== items.length) fail('Planka files contain ambiguous Unicode names.');
  const missing = [];
  for (const [key, size] of required) {
    const item = byKey.get(key.normalize('NFC'));
    if (!item) missing.push(key);
    else if (size !== null && BigInt(item.size) !== size)
      fail('A referenced Planka media file is missing or has the wrong length.');
  }
  if (JSON.stringify(missing.sort()) !== JSON.stringify([...acknowledged].sort()))
    fail(
      'A referenced Planka media file is missing or has the wrong length. Any acknowledgment must match the exact set of missing files.',
    );
  const terms = path.join(directory, 'legacy-terms');
  if (source.method === 'compose' && source.termsMount) {
    await mkdir(terms, { mode: 0o700 });
    dockerCopy(sourceId, '/app/terms/custom', terms);
    await inventory(terms); // refuse unsafe entries; never publish these files as Planner terms
  } else if (
    source.method === 'native' &&
    (await exists(path.join(source.server, 'terms/custom')))
  ) {
    await mkdir(terms, { mode: 0o700 });
    await copyTree(path.join(source.server, 'terms/custom'), terms);
  }
  return items;
}

async function verifyLocal(directory, items) {
  const actual = await inventory(directory);
  const expected = items;
  const byKey = new Map(actual.map((item) => [item.key.normalize('NFC'), item]));
  if (
    actual.length !== expected.length ||
    expected.some((item) => !match(byKey.get(item.key.normalize('NFC')), item))
  )
    fail('Planner local media does not match the verified snapshot.');
}

export async function publishMedia(bundle, storage, directory, items, signal) {
  const staged = path.join(directory, 'media');
  if (storage.type !== 's3') {
    if (await exists(staged)) {
      await verifyLocal(staged, items);
      const previous = path.join(directory, 'empty-planner-data');
      if (await exists(storage.source)) {
        if (
          (await exists(previous)) ||
          (await inventory(storage.source)).some(
            ({ key, size }) => key !== '.gitkeep' || size !== '0',
          )
        ) {
          fail('Unexpected files appeared in Planner local storage before publication.');
        }
        await rename(storage.source, previous);
      }
      await rename(staged, storage.source);
    }
    await verifyLocal(storage.source, items);
    return;
  }
  await verifyLocal(staged, items);
  const client = await s3(bundle.config, (p) => path.resolve(bundle.server, p));
  const Bucket = storage.bucket;
  try {
    const existing = new Set();
    const byKey = new Map(items.map((item) => [item.key, item]));
    for await (const { Key } of list(client, Bucket, signal)) {
      if (!byKey.has(Key)) fail('Unexpected files appeared in Planner S3 storage.');
      existing.add(Key);
    }
    for (const item of items) {
      const Key = item.key;
      if (!existing.has(Key)) {
        const params = {
          Bucket,
          Key,
          Body: createReadStream(path.join(staged, ...segments(Key))),
          ContentLength: Number(item.size),
          ContentType: item.contentType || mime.lookup(Key) || 'application/octet-stream',
          IfNoneMatch: '*',
        };
        if (BigInt(item.size) > 5_000_000_000n) {
          const abortController = new AbortController();
          const abort = () => abortController.abort();
          signal.throwIfAborted();
          signal.addEventListener('abort', abort, { once: true });
          try {
            await new Upload({ client, params, abortController, leavePartsOnError: false }).done();
          } finally {
            signal.removeEventListener('abort', abort);
          }
        } else await client.send(new PutObjectCommand(params), { abortSignal: signal });
      }
      const check = await client.send(new GetObjectCommand({ Bucket, Key }), {
        abortSignal: signal,
      });
      if (!match(item, await checksum(check.Body)))
        fail('A destination S3 checksum did not match its Planka file.');
    }
  } finally {
    client.destroy();
  }
}
