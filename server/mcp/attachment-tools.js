const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { z } = require('zod');

const { id, idempotencyKey, editableCardPath } = require('./card-tools');
const { READ_SCOPE, WRITE_SCOPE } = require('./oauth-provider');
const filenamify = require('../utils/filenamify');
const { authorizeRead } = require('./workspace-tools');
const { fail, withCommandKey } = require('./write-command');

// Leave room for base64 and the RPC envelope in Planner's 1 MiB JSON requests.
const MAX_BYTES = 512 * 1024;
const MAX_BASE64 = 4 * Math.ceil(MAX_BYTES / 3);
const safeBasename = (value) =>
  typeof value === 'string' && value !== '' && !/^\.+$/.test(value) && !/[/\\\0]/.test(value);
const tooLarge = () => fail('File exceeds the 512 KiB MCP transfer limit.');

const upload = {
  name: 'upload_attachment',
  scope: WRITE_SCOPE,
  description:
    'Attach one file (up to 512 KiB) to a card. Supply standard padded base64 bytes, not a path or URL. Reuse the retry key for the same upload.',
  schema: {
    cardId: id,
    filename: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine(safeBasename, 'Expected a filename, not a path.')
      .refine((value) => Buffer.byteLength(filenamify(value)) <= 255, 'Filename is too long.'),
    contentBase64: z.string().max(MAX_BASE64),
    idempotencyKey,
  },
  async run(grant, { idempotencyKey: key, cardId, filename, contentBase64 }) {
    const { card, list, board, project } = await editableCardPath(grant.user, cardId);
    const bytes = Buffer.from(contentBase64, 'base64');
    if (bytes.length > MAX_BYTES) throw tooLarge();
    if (bytes.toString('base64') !== contentBase64)
      throw fail('Expected canonical base64 file content.');
    return withCommandKey(
      grant,
      upload.name,
      'attachment',
      key,
      { cardId, filename, contentBase64 },
      async () => {
        const available = await sails.helpers.utils.getAvailableStorage();
        const { maxUploadFileSize } = sails.config.custom;
        if (
          (available !== null && bytes.length > available) ||
          (maxUploadFileSize && bytes.length > maxUploadFileSize)
        ) {
          throw fail('File exceeds the Planner upload or available storage limit.');
        }
        const dir = await fs.mkdtemp(join(tmpdir(), 'planner-mcp-upload-'));
        try {
          const fd = join(dir, 'upload');
          await fs.writeFile(fd, bytes, { mode: 0o600 });
          const data = await sails.helpers.attachments.processUploadedFile({
            fd,
            filename,
            size: bytes.length,
            type: 'application/octet-stream',
          });
          const attachment = await sails.helpers.attachments.createOne.with({
            project,
            board,
            list,
            values: {
              card,
              creatorUser: grant.user,
              type: Attachment.Types.FILE,
              name: filename,
              data,
            },
          });
          return { id: attachment.id };
        } finally {
          await fs.rm(dir, { recursive: true, force: true });
        }
      },
    );
  },
};

const download = {
  name: 'download_attachment',
  scope: READ_SCOPE,
  description:
    'Download one visible Planner file attachment (up to 512 KiB). Returns filename, MIME type, size in bytes, and exact file bytes as contentBase64. Does not follow link attachments.',
  schema: { id },
  async run(grant, { id: attachmentId }) {
    const attachment = await Attachment.qm.getOneById(attachmentId);
    if (
      !(await authorizeRead('attachment', attachment, grant.user)) ||
      attachment.type !== Attachment.Types.FILE
    ) {
      throw fail('Record not found.');
    }
    const { uploadedFileId, filename, mimeType, size } = attachment.data;
    if (!/^\d+$/.test(uploadedFileId) || !safeBasename(filename)) throw fail('File unavailable.');
    if (Number(size) > MAX_BYTES) throw tooLarge();
    const root = `${sails.config.custom.attachmentsPathSegment}/${uploadedFileId}`;
    const manager = sails.hooks['file-manager'].getInstance();
    const chunks = [];
    let total = 0;
    try {
      const stream = await manager.read(`${root}/${filename}`, { rootPathSegment: root });
      // Do not trust stored size alone: bound the actual stream, including S3 responses.
      // eslint-disable-next-line no-restricted-syntax
      for await (const chunk of stream) {
        total += chunk.length;
        if (total > MAX_BYTES) throw tooLarge();
        chunks.push(chunk);
      }
    } catch (error) {
      if (error.toolMessage) throw error;
      throw fail('File unavailable.');
    }
    return {
      id: attachmentId,
      filename,
      mimeType: mimeType || 'application/octet-stream',
      size: total,
      contentBase64: Buffer.concat(chunks).toString('base64'),
    };
  },
};

module.exports = { attachmentTools: [upload, download] };
