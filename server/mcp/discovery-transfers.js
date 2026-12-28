const { randomUUID } = require('node:crypto');
const { z } = require('zod');

const { id } = require('../discovery/interview-input');
const { scope } = require('../discovery/access');
const { download, uploadPath } = require('../discovery/files');
const { exportFindings } = require('../discovery/knowledge');
const { READ_SCOPE, WRITE_SCOPE } = require('./oauth-provider');
const { idempotencyKey } = require('./card-tools');
const { fail, withCommandKey } = require('./write-command');
const { filenameSchema, CHUNK_BYTES, requireGrant } = require('./attachment-tools');
const { writePart, tooLarge } = require('./attachment-spool');

const maxBytes = 16 * 1024 * 1024;
const offset = z.int().min(0).max(maxBytes);
const transfer = { discoveryId: id, uploadId: z.string().uuid() };
const unavailable = () =>
  fail('Transfer unavailable. Restart on the original connection and server.');
const origin = ({ id: grantId }) => ({ channel: 'mcp', grantId });

const assertMember = async (grant, discoveryId) => {
  const { isMember, discovery } = await scope(grant.user, discoveryId);
  if (!isMember || !['draft', 'active'].includes(discovery.status))
    throw fail('Join an editable Discovery first.');
};

// Use the same transaction barrier for staging, publication and later
// commands (in particular, promotion of staged files into a shared answer).
const lockDiscoveryGrant = (grant, getGrant) =>
  requireGrant(grant, (grantId, clientId) =>
    getGrant(grantId, clientId, { discoveryUserId: grant.user.id }),
  );

const uploads = (operation, spool, getGrant) => {
  const begin = {
    discoveryId: id,
    questionId: id.optional(),
    expectedRevision: z.int().nonnegative(),
    filename: filenameSchema,
    size: z.int().min(1).max(maxBytes),
    idempotencyKey,
  };
  return [
    operation(
      'begin_discovery_upload',
      'Begin/resume a source upload (16 MiB max). Supply questionId to stage only for an independent MCP answer.',
      begin,
      async (grant, args) => {
        await assertMember(grant, args.discoveryId);
        const existing = await spool.current(grant.user.id);
        if (
          existing &&
          (existing.grantId !== grant.id ||
            Object.keys(begin).some((key) => existing[key] !== args[key]))
        )
          throw fail('Upload already in progress. Resume it or cancel first.');
        const item = existing || (await spool.reserve(grant, args));
        item.touched = Date.now();
        return { uploadId: item.uploadId, nextOffset: item.nextOffset, maxChunkBytes: CHUNK_BYTES };
      },
    ),
    operation(
      'write_discovery_chunk',
      'Append 1–49152 bytes as standard padded base64 at nextOffset. Identical retries are safe.',
      {
        ...transfer,
        offset,
        dataBase64: z
          .string()
          .min(1)
          .max((CHUNK_BYTES * 4) / 3),
      },
      async (grant, args, item) => {
        if (!item) throw unavailable();
        await assertMember(grant, args.discoveryId);
        const bytes = Buffer.from(args.dataBase64, 'base64');
        if (!bytes.length || bytes.toString('base64') !== args.dataBase64)
          throw fail('Invalid base64.');
        return writePart(item, args.offset, bytes);
      },
    ),
    operation(
      'cancel_discovery_upload',
      'Discard an unfinished Discovery upload.',
      transfer,
      async (grant, args, item) => {
        if (!item) throw unavailable();
        await scope(grant.user, args.discoveryId);
        await spool.release(item);
        return { cancelled: true };
      },
    ),
    operation(
      'finish_discovery_upload',
      'Publish the source or stage an answer file. Use the original uploadId and retry key.',
      { ...transfer, idempotencyKey },
      async (grant, { discoveryId, uploadId, idempotencyKey: key }, item) => {
        await assertMember(grant, discoveryId);
        if (item && (item.idempotencyKey !== key || item.size !== item.nextOffset))
          throw fail('Check retry key and send remaining bytes first.');
        return withCommandKey(
          grant,
          'finish_discovery_upload',
          'discovery',
          key,
          { discoveryId, uploadId },
          async () => {
            if (!item) throw unavailable();
            try {
              await spool.checkCapacity(item.size);
              const file = await uploadPath(
                grant.user,
                discoveryId,
                {
                  path: item.fd,
                  name: item.filename,
                  mimeType: 'application/octet-stream',
                },
                item.questionId,
                {
                  ...origin(grant),
                  expectedRevision: item.expectedRevision,
                  revalidateGrant: () => lockDiscoveryGrant(grant, getGrant),
                },
              );
              return { id: file.id, staged: !!item.questionId };
            } finally {
              await spool.release(item);
            }
          },
          {
            authorize: async ({ id: fileId }) => {
              const { stream } = await download(grant.user, discoveryId, fileId, origin(grant));
              stream.destroy();
              await requireGrant(grant, getGrant);
            },
          },
        );
      },
    ),
  ];
};

const collect = async ({ stream, size }) => {
  try {
    if (!Number.isSafeInteger(size) || size < 0 || size > maxBytes) throw tooLarge();
    const buffer = Buffer.alloc(size);
    let written = 0;
    // eslint-disable-next-line no-restricted-syntax
    for await (const chunk of stream) {
      if (written + chunk.length > size) throw tooLarge();
      buffer.set(chunk, written);
      written += chunk.length;
    }
    if (written !== size) throw unavailable();
    return buffer;
  } finally {
    stream.destroy();
  }
};

// Pin bytes (particularly generated PDFs) across retries, never a public URL.
// One bounded buffer per grant, at most four including in-flight renders.
const downloads = (operation, getGrant) => {
  const active = new Map();
  const refresh = (item) => {
    // A slow range read must not revive an expired transfer.
    if (active.get(item.grantId) !== item) throw unavailable();
    clearTimeout(item.timer);
    const timer = setTimeout(() => active.delete(item.grantId), 5 * 60 * 1000);
    Object.assign(item, { timer: timer.unref() });
  };
  const begin = (name, description, schema, load) =>
    operation(
      name,
      description,
      { discoveryId: id, ...schema },
      async (grant, args) => {
        const existing = active.get(grant.id);
        if (!existing && active.size >= 4)
          throw fail('Download limit reached. Retry in five minutes.');
        clearTimeout(existing?.timer);
        const item = {
          grantId: grant.id,
          discoveryId: args.discoveryId,
          fileId: args.fileId,
          downloadId: randomUUID(),
        };
        active.set(grant.id, item);
        try {
          const { buffer, filename, mimeType, size = buffer?.length } = await load(grant, args);
          if (!Number.isSafeInteger(size) || size < 0 || size > maxBytes) throw tooLarge();
          item.buffer = buffer;
          item.size = size;
          await requireGrant(grant, getGrant);
          refresh(item);
          return {
            downloadId: item.downloadId,
            size,
            filename,
            mimeType,
            maxChunkBytes: CHUNK_BYTES,
          };
        } catch (error) {
          active.delete(grant.id);
          throw error;
        }
      },
      READ_SCOPE,
    );
  return [
    begin(
      'download_discovery_file',
      'Pin a permitted Discovery file until five minutes of inactivity. Use read_discovery_chunk for bytes.',
      { fileId: id },
      async (grant, args) => {
        const file = await download(grant.user, args.discoveryId, args.fileId, origin(grant));
        file.stream.destroy();
        return file;
      },
    ),
    begin(
      'export_discovery_findings',
      'Pin a current or captured Findings export until five minutes of inactivity. Use read_discovery_chunk for bytes.',
      { format: z.enum(['md', 'pdf']), snapshotId: id.optional() },
      (grant, args) => exportFindings(grant.user, args.discoveryId, args.format, args.snapshotId),
    ),
    operation(
      'read_discovery_chunk',
      'Read bytes by offset. Decode each base64 part individually and stop at nextOffset:null.',
      {
        discoveryId: id,
        downloadId: z.string().uuid(),
        offset,
        limit: z.int().min(1).max(CHUNK_BYTES).default(CHUNK_BYTES),
      },
      async (grant, args) => {
        const item = active.get(grant.id);
        if (
          !item ||
          item.grantId !== grant.id ||
          item.discoveryId !== args.discoveryId ||
          item.downloadId !== args.downloadId
        )
          throw unavailable();
        if (args.offset > item.size || (args.offset && args.offset === item.size))
          throw fail('Invalid byte offset.');
        const end = Math.min(item.size, args.offset + args.limit);
        let bytes;
        if (item.fileId) {
          const file = await download(grant.user, args.discoveryId, item.fileId, {
            ...origin(grant),
            ...(item.size && { range: { start: args.offset, end: end - 1 } }),
          });
          bytes = await collect({ stream: file.stream, size: end - args.offset });
        } else {
          bytes = item.buffer.subarray(args.offset, end);
        }
        const current = await requireGrant(grant, getGrant);
        await scope(current.user, args.discoveryId);
        refresh(item);
        return { dataBase64: bytes.toString('base64'), nextOffset: end < item.size ? end : null };
      },
      READ_SCOPE,
    ),
  ];
};

const discoveryTransfers = (getGrant, spool) => {
  const operation = (name, description, schema, run, access = WRITE_SCOPE) => ({
    name,
    description,
    schema,
    scope: access,
    run: (grant, args) =>
      spool.serialize(grant.user.id, async () => {
        const current = await requireGrant(grant, getGrant);
        const item = args.uploadId && (await spool.current(current.user.id));
        const owned =
          item &&
          item.grantId === grant.id &&
          item.discoveryId === args.discoveryId &&
          item.uploadId === args.uploadId;
        return run(current, args, owned ? item : null);
      }),
  });
  return [...uploads(operation, spool, getGrant), ...downloads(operation, getGrant)];
};

module.exports = { discoveryTransfers, lockDiscoveryGrant };
