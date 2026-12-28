const { createWriteStream } = require('node:fs');
const { stat } = require('node:fs/promises');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { z } = require('zod');

const { id, idempotencyKey, editableCardPath } = require('./card-tools');
const { READ_SCOPE, WRITE_SCOPE } = require('./oauth-provider');
const filenamify = require('../utils/filenamify');
const { authorizeRead } = require('./workspace-tools');
const { fail, withCommandKey, recordedId } = require('./write-command');

const { collection } = require('../db/mongo');
const {
  createSpool,
  cleanupAbandoned,
  writePart,
  uploadMax,
  tooLarge,
  MAX_BYTES,
} = require('./attachment-spool');

const CHUNK_BYTES = 48 * 1024;
const isControlCharacter = (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127;
const safeBasename = (value) =>
  typeof value === 'string' &&
  value !== '' &&
  value.isWellFormed() &&
  !/^\.+$/.test(value) &&
  !/[/\\]/.test(value) &&
  !Array.from(value).some(isControlCharacter);
const filenameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(safeBasename, 'Expected a filename, not a path.')
  .refine((value) => Buffer.byteLength(filenamify(value)) <= 255, 'Filename is too long.');
const notFound = () => fail('Record not found.', 404);
const encodeHeader = (value) =>
  encodeURIComponent(value).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
const transferUrl = (path) => `${sails.config.custom.baseUrl}/mcp/attachments/${path}`;

const getFile = async (user, attachmentId) => {
  const attachment = await Attachment.qm.getOneById(attachmentId);
  if (
    !(await authorizeRead('attachment', attachment, user)) ||
    attachment.type !== Attachment.Types.FILE
  ) {
    throw notFound();
  }
  const { uploadedFileId, filename, size } = attachment.data;
  if (!/^\d+$/.test(uploadedFileId) || !safeBasename(filename)) throw notFound();
  if (Number(size) > MAX_BYTES) throw tooLarge();
  return attachment.data;
};

const upload = {
  name: 'upload_attachment',
  scope: WRITE_SCOPE,
  description:
    'Prepare a streamed attachment upload. Send the raw file in the returned HTTP request (up to 1 GiB) using the same MCP OAuth bearer token. Do not send bytes in the tool call.',
  schema: { cardId: id, filename: filenameSchema, idempotencyKey },
  async run(grant, { cardId, filename, idempotencyKey: key }) {
    await editableCardPath(grant.user, cardId);
    return {
      method: 'PUT',
      url: transferUrl(`cards/${cardId}`),
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Planner-Filename': encodeHeader(filename),
        'Idempotency-Key': key,
      },
      maxBytes: uploadMax(),
    };
  },
};

const download = {
  name: 'download_attachment',
  scope: READ_SCOPE,
  description:
    'Prepare a streamed download of a visible file attachment. Send the returned HTTP request with the same MCP OAuth bearer token to receive the raw bytes. Link attachments are not followed.',
  schema: { id },
  async run(grant, { id: attachmentId }) {
    const { filename, mimeType, size } = await getFile(grant.user, attachmentId);
    return {
      method: 'GET',
      url: transferUrl(attachmentId),
      filename,
      mimeType: mimeType || 'application/octet-stream',
      size,
      maxBytes: MAX_BYTES,
    };
  },
};

const meter = (maxBytes, digest) => {
  let bytes = 0;
  return new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > maxBytes) return callback(tooLarge());
      if (digest) digest.update(chunk);
      return callback(null, chunk);
    },
  });
};

const requireGrant = async (grant, getGrant) => {
  const current = await getGrant(grant.id, grant.clientId);
  if (!current) throw fail('MCP authorization required.', 401);
  return { ...grant, user: current.user };
};

const receipts = () => collection('mcp_attachment_receipts');
const saveReceipt = (item, fields) =>
  receipts().insertOne({
    _id: item.uploadId,
    grantId: item.grantId,
    ...fields,
    expiresAt: new Date(Date.now() + 86400000),
  });

const publish = async (item, grant, getGrant, spool) => {
  const { fd, filename, cardId, size, digest } = item;
  const current = await requireGrant(grant, getGrant);
  await editableCardPath(current.user, cardId);
  await spool.checkCapacity(size);
  return withCommandKey(
    current,
    upload.name,
    'attachment',
    item.idempotencyKey,
    { cardId, filename, length: size, sha256: digest.copy().digest('hex') },
    async (commandId) => {
      if ((await stat(fd)).size !== size) throw fail('Incomplete upload.', 400);
      // Link the upload to the retry ledger before any publication side effects.
      // A restart after the command commits can no longer lose this association.
      if (!item.streaming) await saveReceipt(item, { commandId });
      const data = await sails.helpers.attachments.processUploadedFile({
        fd,
        filename,
        size,
        type: 'application/octet-stream',
      });
      // Object storage and thumbnail processing can be slow. Resolve the
      // current board and grant again before creating a visible record.
      let path;
      try {
        const latest = await requireGrant(grant, getGrant);
        path = await editableCardPath(latest.user, cardId);
      } catch (error) {
        const root = `${sails.config.custom.attachmentsPathSegment}/${data.uploadedFileId}`;
        await sails.hooks['file-manager'].getInstance().deleteDir(`${root}/`);
        await UploadedFile.qm.deleteOne(data.uploadedFileId);
        throw error;
      }
      const attachment = await sails.helpers.attachments.createOne.with({
        project: path.project,
        board: path.board,
        list: path.list,
        values: {
          card: path.card,
          creatorUser: current.user,
          type: Attachment.Types.FILE,
          name: filename,
          data,
        },
      });
      return { id: attachment.id };
    },
  );
};

const streamUpload = async (req, grant, cardId, getGrant, spool) => {
  const contentType = req.headers['content-type'];
  if (contentType !== 'application/octet-stream' || req.headers['content-encoding']) {
    throw fail('Send an unencoded application/octet-stream body.', 415);
  }
  const lengthHeader = req.headers['content-length'];
  if (!/^\d+$/.test(lengthHeader)) throw fail('Content-Length is required.', 411);
  const length = Number(lengthHeader);
  if (length > uploadMax()) throw tooLarge();
  const key = idempotencyKey.safeParse(req.headers['idempotency-key']);
  let filename;
  try {
    filename = filenameSchema.parse(decodeURIComponent(req.headers['x-planner-filename'] || ''));
  } catch {
    throw fail('Invalid X-Planner-Filename header.', 400);
  }
  if (!key.success) throw fail('Invalid Idempotency-Key header.', 400);
  await editableCardPath(grant.user, cardId);
  const item = await spool.reserve(
    grant,
    { cardId, filename, size: length, idempotencyKey: key.data },
    true,
  );
  try {
    await pipeline(req, meter(length, item.digest), createWriteStream(item.fd));
    return await publish(item, grant, getGrant, spool);
  } finally {
    await spool.release(item);
  }
};

const streamDownload = async (res, user, attachmentId) => {
  const { uploadedFileId, filename } = await getFile(user, attachmentId);
  const root = `${sails.config.custom.attachmentsPathSegment}/${uploadedFileId}`;
  const manager = sails.hooks['file-manager'].getInstance();
  let stream;
  let headers;
  try {
    [stream, headers] = await manager.read(`${root}/${filename}`, {
      rootPathSegment: root,
      withHeaders: true,
    });
  } catch {
    throw notFound();
  }
  const length = headers['Content-Length'];
  if (length > MAX_BYTES) {
    stream.destroy();
    throw tooLarge();
  }
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeHeader(filename)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (length !== undefined) res.setHeader('Content-Length', length);
  await pipeline(stream, meter(MAX_BYTES), res);
};

const offsetSchema = z.number().int().min(0).max(MAX_BYTES);
const readChunk = {
  name: 'read_attachment_chunk',
  scope: READ_SCOPE,
  description:
    'Read visible file bytes as base64 from offset, up to 49152 bytes. Stop at nextOffset:null. Never follows links.',
  schema: {
    id,
    offset: offsetSchema,
    limit: z.number().int().min(1).max(CHUNK_BYTES).optional(),
  },
  async run(grant, { id: attachmentId, offset, limit = CHUNK_BYTES }) {
    const { uploadedFileId, filename, mimeType, size } = await getFile(grant.user, attachmentId);
    if (
      !Number.isSafeInteger(size) ||
      size < 0 ||
      offset > size ||
      (offset === size && size !== 0)
    ) {
      throw fail('Invalid byte offset.');
    }
    const result = {
      id: attachmentId,
      filename,
      mimeType: mimeType || 'application/octet-stream',
      size,
    };
    if (!size) return { ...result, dataBase64: '', nextOffset: null };
    const root = `${sails.config.custom.attachmentsPathSegment}/${uploadedFileId}`;
    const next = Math.min(offset + limit, size);
    const end = next - 1;
    const manager = sails.hooks['file-manager'].getInstance();
    try {
      const [stream, headers] = await manager.read(`${root}/${filename}`, {
        rootPathSegment: root,
        withHeaders: true,
        range: { start: offset, end },
      });
      if (headers['Content-Range'] !== `bytes ${offset}-${end}/${size}`) {
        stream.destroy();
        throw notFound();
      }
      const bytes = Buffer.alloc(next - offset);
      let count = 0;
      // eslint-disable-next-line no-restricted-syntax
      for await (const chunk of stream) {
        if (count + chunk.length > bytes.length) throw notFound();
        bytes.set(chunk, count);
        count += chunk.length;
      }
      if (count !== bytes.length) throw notFound();
      return {
        ...result,
        dataBase64: bytes.toString('base64'),
        nextOffset: next === size ? null : next,
      };
    } catch {
      throw notFound();
    }
  },
};

const uploadIdSchema = { uploadId: z.string().uuid() };
const restart = () => fail('Upload unavailable. Restart on the original connection and server.');
const createAttachmentTransfers = async (getGrant) => {
  const spool = createSpool();
  await cleanupAbandoned();
  await receipts().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  const timer = setInterval(() => {
    spool.sweep().catch(() => sails.log.error('MCP upload cleanup failed'));
  }, 60000);
  timer.unref();
  sails.once('lower', () => clearInterval(timer));

  const operation = (name, description, schema, run) => ({
    name,
    description,
    schema,
    scope: WRITE_SCOPE,
    run: (grant, args) =>
      spool.serialize(grant.user.id, async () => {
        const current = await requireGrant(grant, getGrant);
        const item = await spool.current(current.user.id);
        const owned =
          item?.grantId === grant.id &&
          item.cardId &&
          (!args.uploadId || args.uploadId === item.uploadId);
        return run(current, args, owned ? item : null);
      }),
  });

  const begin = operation(
    'begin_attachment_upload',
    'Begin or resume an editor upload by exact size in bytes and retry key. Use the returned uploadId, nextOffset and maxChunkBytes. Idle uploads expire after 30 minutes.',
    { ...upload.schema, size: offsetSchema },
    async (grant, args, item) => {
      await editableCardPath(grant.user, args.cardId);
      if (
        item &&
        Object.keys(upload.schema)
          .concat('size')
          .some((key) => item[key] !== args[key])
      ) {
        throw fail('An upload is already in progress. Resume it or cancel first.');
      }
      const session = item || (await spool.reserve(grant, args));
      session.touched = Date.now();
      return {
        uploadId: session.uploadId,
        nextOffset: session.nextOffset,
        maxChunkBytes: CHUNK_BYTES,
      };
    },
  );
  const write = operation(
    'write_attachment_chunk',
    'Append 1–49152 bytes in standard padded base64 at nextOffset. An identical retry does not append twice.',
    {
      ...uploadIdSchema,
      offset: offsetSchema,
      dataBase64: z
        .string()
        .min(1)
        .max((CHUNK_BYTES * 4) / 3),
    },
    async (grant, { offset, dataBase64 }, item) => {
      if (!item) throw restart();
      const bytes = Buffer.from(dataBase64, 'base64');
      if (!bytes.length || bytes.toString('base64') !== dataBase64) throw fail('Invalid base64.');
      await editableCardPath(grant.user, item.cardId);
      return writePart(item, offset, bytes);
    },
  );
  const cancel = operation(
    'cancel_attachment_upload',
    'Discard an unfinished upload and release its reservation.',
    uploadIdSchema,
    async (grant, args, item) => {
      if (!item) throw restart();
      await spool.release(item);
      return { cancelled: true };
    },
  );
  const finish = operation(
    'finish_attachment_upload',
    'Publish the complete file. Retry this uploadId within 24 hours for the visible attachment ID.',
    uploadIdSchema,
    async (grant, { uploadId }, item) => {
      const receipt = await receipts().findOne({
        _id: uploadId,
        grantId: grant.id,
        expiresAt: { $gt: new Date() },
      });
      if (receipt) {
        const recordId = receipt.recordId || (await recordedId(receipt.commandId));
        if (item) await spool.release(item);
        await getFile(grant.user, recordId);
        return { id: recordId, replayed: true };
      }
      if (!item) throw restart();
      if (item.nextOffset !== item.size)
        throw fail('Upload incomplete. Send remaining bytes first.');
      const result = await publish(item, grant, getGrant, spool);
      // A new upload ID may replay an earlier transfer (including HTTP).
      // No new command ran in that case, so save its already-visible result.
      if (result.replayed) await saveReceipt(item, { recordId: result.id });
      await spool.release(item);
      return result;
    },
  );
  return {
    spool,
    tools: [upload, download, begin, write, cancel, finish, readChunk],
    streamUpload: (req, grant, cardId) => streamUpload(req, grant, cardId, getGrant, spool),
  };
};

module.exports = {
  createAttachmentTransfers,
  streamDownload,
  filenameSchema,
  CHUNK_BYTES,
  requireGrant,
};
