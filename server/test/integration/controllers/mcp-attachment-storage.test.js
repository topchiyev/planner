const assert = require('node:assert/strict');
const { mkdtemp, rm, stat } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Readable } = require('node:stream');
const { buffer } = require('node:stream/consumers');
const { GetObjectCommand } = require('@aws-sdk/client-s3');

const S3FileManager = require('../../../api/hooks/file-manager/S3FileManager');
const { createSpool, cleanupAbandoned } = require('../../../mcp/attachment-spool');

describe('MCP file chunks storage', () => {
  it('reserves private staging across streaming and tools; idle expiry and startup remove abandoned bytes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'planner-spool-test-'));
    const spool = createSpool(root);
    const reserve = (id, streaming) => spool.reserve({ id, user: { id } }, { size: 1 }, streaming);
    try {
      const first = await reserve('first');
      assert.equal((await stat(first.dir)).mode % 512, 0o700);
      assert.equal((await stat(first.fd)).mode % 512, 0o600);
      await assert.rejects(reserve('first', true), { status: 429 });
      const others = await Promise.all([
        reserve('second', true),
        reserve('third'),
        reserve('fourth'),
      ]);
      await assert.rejects(reserve('fifth', true), { status: 429 });
      first.touched -= 30 * 60 * 1000;
      await spool.sweep();
      await assert.rejects(stat(first.dir), { code: 'ENOENT' });
      assert.equal(await spool.current('first'), null);
      const replacement = await reserve('first', true);
      await cleanupAbandoned(root);
      await Promise.all(
        [...others, replacement].map((item) => assert.rejects(stat(item.dir), { code: 'ENOENT' })),
      );
      assert.equal(await createSpool(root).current('third'), null);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it('accounts for other outstanding reservations before admitting another upload', async () => {
    const { storageLimit } = await InternalConfig.qm.getOneMain();
    const { total } = await StorageUsage.qm.getOneMain();
    const spool = createSpool();
    let item;
    try {
      await InternalConfig.qm.updateOneMain({
        storageLimit: `${Number(total) + 10}B`,
      });
      item = await spool.reserve({ id: 'one', user: { id: '1' } }, { size: 6 });
      await assert.rejects(spool.reserve({ id: 'two', user: { id: '2' } }, { size: 5 }, true), {
        status: 413,
      });
    } finally {
      await InternalConfig.qm.updateOneMain({ storageLimit });
      if (item) await spool.release(item);
    }
  });

  it('requests inclusive S3 ranges without changing ordinary GetObject reads', async () => {
    const payload = Buffer.from([255, 0, 1, 2, 3]);
    const requests = [];
    const manager = new S3FileManager({
      async send(command) {
        assert.ok(command instanceof GetObjectCommand);
        requests.push(command.input);
        const match = /^bytes=(\d+)-(\d+)$/.exec(command.input.Range);
        const part = match ? payload.subarray(Number(match[1]), Number(match[2]) + 1) : payload;
        return {
          Body: Readable.from([part]),
          ContentRange: match && `bytes ${match[1]}-${match[2]}/${payload.length}`,
          ContentLength: part.length,
        };
      },
    });
    const read = async (range) => {
      const [stream, headers] = await manager.read('files/example', {
        withHeaders: true,
        range,
      });
      const bytes = await buffer(stream);
      assert.equal(headers['Content-Length'], bytes.length);
      assert.equal(
        headers['Content-Range'],
        range ? `bytes ${range.start}-${range.end}/5` : undefined,
      );
      return bytes;
    };
    const head = await read({ start: 0, end: 2 });
    const tail = await read({ start: 3, end: 4 });
    assert.deepEqual(Buffer.concat([head, tail]), payload);
    assert.deepEqual(await read(), payload);
    assert.deepEqual(
      requests.map((request) => request.Range),
      ['bytes=0-2', 'bytes=3-4', undefined],
    );
    assert.ok(!Object.hasOwn(requests[2], 'Range'));
  });
});
