const { createHash, randomUUID } = require('node:crypto');
const { lstat, mkdtemp, open, readdir, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const { fail } = require('./write-command');

const MAX_BYTES = 1024 ** 3;
const IDLE_MS = 30 * 60 * 1000;
const uploadMax = () => Math.min(MAX_BYTES, sails.config.custom.maxUploadFileSize || MAX_BYTES);
const tooLarge = () =>
  fail('File exceeds the attachment transfer or available storage limit.', 413);

// A process owns only its own random, private directories. Do not sweep a
// different live worker's uploads when several workers share a temp volume.
const prefix = 'planner-mcp-spool-';
const cleanupAbandoned = async (root = tmpdir()) => {
  const entries = await readdir(root, { withFileTypes: true });
  await Promise.all(
    entries.map(async (entry) => {
      const match = /^planner-mcp-spool-([1-9]\d{0,6})-[a-zA-Z0-9]{6}$/.exec(entry.name);
      if (!entry.isDirectory() || !match) return;
      const pid = Number(match[1]);
      if (pid !== process.pid) {
        try {
          process.kill(pid, 0);
          return;
        } catch (error) {
          if (error.code !== 'ESRCH') return;
        }
      }
      const dir = join(root, entry.name);
      const stat = await lstat(dir).catch(() => null);
      if (stat?.isDirectory() && stat.uid === process.getuid?.()) {
        await rm(dir, { recursive: true, force: true });
      }
    }),
  );
};

const createSpool = (root = tmpdir()) => {
  const active = new Map();
  const queues = new Map();

  // One slot per account. Serialize even begin/cancel/expiry so a queued
  // request must resolve the session and check its rights again at dispatch.
  const serialize = (userId, operation) => {
    const previous = queues.get(userId) || Promise.resolve();
    const next = previous
      .catch(() => {})
      .then(operation)
      .finally(() => {
        if (queues.get(userId) === next) queues.delete(userId);
      });
    queues.set(userId, next);
    return next;
  };

  const checkCapacity = async (size) => {
    if (size > uploadMax()) throw tooLarge();
    const available = await sails.helpers.utils.getAvailableStorage();
    const reserved = [...active.values()].reduce((sum, item) => sum + item.size, 0);
    if (available !== null && reserved > available) throw tooLarge();
  };

  const release = async (item) => {
    try {
      if (item.dir) await rm(item.dir, { recursive: true, force: true });
    } finally {
      active.delete(item.userId);
    }
  };

  const reserve = async (grant, inputs, streaming = false) => {
    const userId = grant.user.id;
    if (active.size >= 4 || active.has(userId)) throw fail('Upload limit reached.', 429);
    const item = {
      ...inputs,
      userId,
      grantId: grant.id,
      streaming,
      uploadId: randomUUID(),
      nextOffset: 0,
      digest: createHash('sha256'),
      touched: Date.now(),
    };
    active.set(userId, item);
    try {
      await checkCapacity(item.size);
      item.dir = await mkdtemp(join(root, `${prefix}${process.pid}-`));
      item.fd = join(item.dir, 'upload');
      const file = await open(item.fd, 'wx', 0o600);
      await file.close();
      return item;
    } catch (error) {
      await release(item);
      throw error;
    }
  };

  const current = async (userId) => {
    const item = active.get(userId);
    if (!item || item.streaming) return null;
    if (Date.now() - item.touched < IDLE_MS) return item;
    await release(item);
    return null;
  };

  const sweep = () =>
    Promise.all([...active.keys()].map((userId) => serialize(userId, () => current(userId))));

  return { serialize, checkCapacity, reserve, current, release, sweep };
};

const writePart = async (item, offset, bytes) => {
  const end = offset + bytes.length;
  if (
    offset > item.nextOffset ||
    end > item.size ||
    (offset < item.nextOffset && end > item.nextOffset)
  ) {
    throw fail('Invalid chunk range. Resume at the next byte offset.');
  }
  const file = await open(item.fd, 'r+');
  try {
    if (offset < item.nextOffset) {
      const stored = Buffer.alloc(bytes.length);
      const { bytesRead } = await file.read(stored, 0, bytes.length, offset);
      if (bytesRead !== bytes.length || !stored.equals(bytes)) throw fail('Conflicting chunk.');
    } else {
      const { bytesWritten } = await file.write(bytes, 0, bytes.length, offset);
      if (bytesWritten !== bytes.length) throw fail('Incomplete write. Retry this chunk.');
      item.digest.update(bytes);
      Object.assign(item, { nextOffset: end });
    }
    Object.assign(item, { touched: Date.now() });
    return { nextOffset: item.nextOffset };
  } finally {
    await file.close();
  }
};

module.exports = {
  createSpool,
  cleanupAbandoned,
  writePart,
  uploadMax,
  tooLarge,
  MAX_BYTES,
};
