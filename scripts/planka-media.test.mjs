import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { publishMedia, stageMedia } from './planka-media.mjs';

async function fixture(t) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'planner-s3-fixture-'));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const buckets = new Map([
    ['source', new Map()],
    ['target', new Map()],
  ]);
  const requests = [];
  const server = createServer(async (req, res) => {
    const [bucket, ...parts] = new URL(req.url, 'http://localhost').pathname
      .slice(1)
      .split('/')
      .map(decodeURIComponent);
    const key = parts.join('/');
    const namespace = buckets.get(bucket);
    requests.push({
      method: req.method,
      bucket,
      key,
      ifMatch: req.headers['if-match'],
      ifNoneMatch: req.headers['if-none-match'],
    });
    if (req.method === 'GET' && !key) {
      res.setHeader('content-type', 'application/xml');
      res.end(
        `<ListBucketResult><IsTruncated>false</IsTruncated><KeyCount>${namespace.size}</KeyCount>${[...namespace].map(([k, v]) => `<Contents><Key>${k}</Key><ETag>&quot;fixture&quot;</ETag><Size>${v.length}</Size></Contents>`).join('')}</ListBucketResult>`,
      );
    } else if (req.method === 'GET' && namespace.has(key)) {
      res.setHeader('content-type', 'application/octet-stream');
      res.end(namespace.get(key));
    } else if (req.method === 'PUT' && !namespace.has(key)) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      namespace.set(key, Buffer.concat(chunks));
      res.end();
    } else {
      res.statusCode = 412;
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const config = {
    S3_ENDPOINT: `http://127.0.0.1:${server.address().port}`,
    S3_REGION: 'fixture',
    S3_FORCE_PATH_STYLE: 'true',
    S3_ACCESS_KEY_ID: 'unused-fixture-user',
    S3_SECRET_ACCESS_KEY: 'unused-fixture-key',
    S3_REQUEST_CHECKSUM_CALCULATION: 'WHEN_REQUIRED',
  };
  return { tmp, buckets, requests, config };
}

const k = 'private/attachments/file-id/fixture.txt';
const signal = new AbortController().signal;

test('streams S3 bytes to an independent bucket and checks replay, missing originals and conflicts', async (t) => {
  const { tmp, buckets, requests, config } = await fixture(t);
  const source = { config, method: 'compose', storage: { type: 's3', bucket: 'source' } };
  const target = { type: 's3', bucket: 'target' };
  const bytes = Buffer.from('fixture');
  buckets.get('source').set(k, bytes);
  const items = await stageMedia(source, 'no-container-used', tmp, new Map([[k, 7n]]), signal);
  assert.equal(items.length, 1);
  assert.equal(items[0].size, '7');
  await publishMedia({ config }, target, tmp, items, signal);
  assert.deepEqual(buckets.get('target').get(k), bytes);
  await publishMedia({ config }, target, tmp, items, signal);
  assert.ok(
    requests
      .filter((r) => r.bucket === 'source' && r.key)
      .every(({ ifMatch }) => ifMatch === '"fixture"'),
  );
  assert.deepEqual(
    requests
      .filter((r) => r.method === 'PUT')
      .map(({ bucket, ifNoneMatch }) => [bucket, ifNoneMatch]),
    [['target', '*']],
  );
  buckets.get('target').set(k, Buffer.from('wrong!!'));
  await assert.rejects(publishMedia({ config }, target, tmp, items, signal), /checksum/);
  await rm(path.join(tmp, 'media'), { recursive: true });
  const missing = `${k}.missing`;
  const required = new Map([
    [k, 7n],
    [missing, 7n],
  ]);
  await assert.rejects(
    stageMedia(source, 'no-container-used', tmp, required, signal),
    /wrong length/,
  );
  await rm(path.join(tmp, 'media'), { recursive: true });
  assert.deepEqual(
    await stageMedia(source, 'no-container-used', tmp, required, signal, [missing]),
    items,
  );
  await rm(path.join(tmp, 'media'), { recursive: true });
  await assert.rejects(
    stageMedia(
      source,
      'no-container-used',
      tmp,
      new Map([
        [k, 8n],
        [missing, 7n],
      ]),
      signal,
      [missing],
    ),
    /wrong length/,
  );
});
