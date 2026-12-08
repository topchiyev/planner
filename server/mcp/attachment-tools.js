const { createHash } = require('node:crypto');
const { createWriteStream } = require('node:fs');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { z } = require('zod');

const { id, idempotencyKey, editableCardPath } = require('./card-tools');
const { READ_SCOPE, WRITE_SCOPE } = require('./oauth-provider');
const filenamify = require('../utils/filenamify');
const { authorizeRead } = require('./workspace-tools');
const { fail, withCommandKey } = require('./write-command');

const MAX_BYTES = 1024 ** 3;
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
const uploadMax = () => Math.min(MAX_BYTES, sails.config.custom.maxUploadFileSize || MAX_BYTES);
const tooLarge = () =>
  fail('File exceeds the attachment transfer or available storage limit.', 413);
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

const streamUpload = async (req, grant, cardId, getGrant) => {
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
  const available = await sails.helpers.utils.getAvailableStorage();
  if (available !== null && length > available) throw tooLarge();
  const dir = await mkdtemp(join(tmpdir(), 'planner-mcp-upload-'));
  try {
    const fd = join(dir, 'upload');
    const digest = createHash('sha256');
    await pipeline(req, meter(length, digest), createWriteStream(fd, { mode: 0o600 }));
    const current = await getGrant(grant.id, grant.clientId);
    if (!current) throw fail('MCP authorization required.', 401);
    const { card, list, board, project } = await editableCardPath(current.user, cardId);
    return await withCommandKey(
      { ...grant, user: current.user },
      upload.name,
      'attachment',
      key.data,
      { cardId, filename, length, sha256: digest.digest('hex') },
      async () => {
        const data = await sails.helpers.attachments.processUploadedFile({
          fd,
          filename,
          size: length,
          type: contentType,
        });
        const attachment = await sails.helpers.attachments.createOne.with({
          project,
          board,
          list,
          values: {
            card,
            creatorUser: current.user,
            type: Attachment.Types.FILE,
            name: filename,
            data,
          },
        });
        return { id: attachment.id };
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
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

module.exports = { attachmentTools: [upload, download], streamUpload, streamDownload };
