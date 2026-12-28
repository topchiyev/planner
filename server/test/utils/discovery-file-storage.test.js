const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { buffer } = require('node:stream/consumers');
const sharp = require('sharp');
const LocalFileManager = require('../../api/hooks/file-manager/LocalFileManager');
const S3FileManager = require('../../api/hooks/file-manager/S3FileManager');
const storage = require('../../discovery/file-storage');

// Exercise the real S3 manager and SDK upload path, replacing only network I/O.
const fakeS3 = () => {
  const objects = new Map();
  return new S3FileManager({
    config: { endpoint: async () => ({ protocol: 'https:', hostname: 'invalid' }) },
    async send({ input }) {
      const { Key: key, Body: body, Range: range } = input;
      assert.equal(input.Bucket, 'test');
      assert.match(key, /^private\/attachments\/discovery-\d{20}\/(original|preview\.png)$/);
      if (body) {
        objects.set(key, Buffer.from(body));
        return {};
      }
      const bytes = objects.get(key);
      if (!range) return { Body: Readable.from(bytes) };
      assert.equal(range, 'bytes=1-3');
      return { Body: Readable.from(bytes.subarray(1, 4)) };
    },
  });
};

describe('Discovery file storage', () => {
  let original;
  let root;
  let manager;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'discovery-storage-'));
    original = global.sails;
    global.sails = {
      config: {
        custom: {
          uploadsBasePath: root,
          attachmentsPathSegment: 'private/attachments',
          s3Bucket: 'test',
        },
      },
      hooks: { 'file-manager': { getInstance: () => manager } },
    };
  });

  afterEach(async () => {
    global.sails = original;
    await fs.rm(root, { force: true, recursive: true });
  });

  ['local', 'S3'].forEach((kind) => {
    it(`round trips originals, ranges and generated previews via ${kind}`, async () => {
      manager = kind === 'local' ? new LocalFileManager() : fakeS3();
      const input = path.join(root, 'spool');
      const data = await sharp({
        create: { width: 900, height: 100, channels: 3, background: 'red' },
      })
        .png()
        .toBuffer();
      await fs.writeFile(input, data);
      const { metadata, preview } = await storage.inspect(input, '../a\r\n.jpg', data.length);
      assert.doesNotMatch(metadata.name, /[\\/\r\n]/);
      assert.equal(metadata.mimeType, 'image/png');
      assert.equal((await sharp(preview).metadata()).width, 720);
      await storage.save('12', input, preview);
      const source = { id: '12', ...metadata };
      assert.deepEqual(await buffer((await storage.open(source)).stream), data);
      const part = await storage.open(source, false, { start: 1, end: 3 });
      assert.deepEqual(await buffer(part.stream), data.subarray(1, 4));
      const image = await storage.open(source, true);
      assert.equal(image.size, preview.length);
      assert.deepEqual(await buffer(image.stream), preview);
      assert.deepEqual(await fs.readFile(input), data);
    });
  });

  it('does not render markup or use paths from filenames', async () => {
    const input = path.join(root, 'spool');
    await fs.writeFile(input, '<svg onload="alert(1)"/>');
    const { metadata } = await storage.inspect(input, 'test.png', 24);
    assert.equal(metadata.previewSize, 0);
    assert.throws(() => storage.storageId('../12'));
    assert(!storage.storageId('123').startsWith(storage.storageId('12')));
  });
});
