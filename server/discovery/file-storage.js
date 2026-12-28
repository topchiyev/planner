const fs = require('node:fs');
const { Readable } = require('node:stream');
const { fileTypeFromFile } = require('file-type');
const sharp = require('sharp');

const { MAX_SIZE_TO_PROCESS_AS_IMAGE } = require('../constants');
const filenamify = require('../utils/filenamify');

const BINARY = 'application/octet-stream';
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const manager = () => sails.hooks['file-manager'].getInstance();

// Fixed width and a separate namespace: the S3 manager deletes by prefix.
const storageId = (id) => {
  if (typeof id !== 'string' || !/^[1-9]\d{0,18}$/.test(id))
    throw new Error('Invalid Discovery file ID');
  return `discovery-${id.padStart(20, '0')}`;
};
const directory = (id) => `${sails.config.custom.attachmentsPathSegment}/${storageId(id)}`;

const inspect = async (path, name, size) => {
  // Neither the supplied content type nor the extension controls inline rendering.
  const detected = await fileTypeFromFile(path).catch(() => null);
  const mimeType = detected?.mime || BINARY;
  let preview;
  if (IMAGE_TYPES.has(mimeType) && size <= MAX_SIZE_TO_PROCESS_AS_IMAGE) {
    preview = await sharp(path, { limitInputPixels: 32000000 })
      .rotate()
      .resize(720, 720, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer()
      .catch(() => null);
  }
  return {
    metadata: {
      name: filenamify(name.trim()).normalize('NFC') || 'file',
      size,
      mimeType,
      previewSize: preview?.length || 0,
    },
    preview,
  };
};

const save = async (id, path, preview) => {
  const root = directory(id);
  const stream = fs.createReadStream(path);
  try {
    await manager().save(`${root}/original`, stream, BINARY);
  } finally {
    stream.destroy();
  }
  if (preview) await manager().save(`${root}/preview.png`, Readable.from(preview), 'image/png');
};

const open = async ({ id, name, mimeType, size, previewSize }, preview, range) => {
  const root = directory(id);
  const stream = await manager().read(`${root}/${preview ? 'preview.png' : 'original'}`, {
    rootPathSegment: root,
    range,
  });
  return {
    stream,
    filename: preview ? 'preview.png' : name,
    mimeType: preview ? 'image/png' : mimeType,
    size: preview ? previewSize : size,
  };
};

const originalSize = (id) => manager().getSize(`${directory(id)}/original`);

module.exports = { storageId, inspect, save, open, originalSize };
