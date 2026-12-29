/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { hasBoardRead } = require('../../../utils/workspace-access');
const { idInput } = require('../../../utils/inputs');

const Errors = {
  FILE_ATTACHMENT_NOT_FOUND: {
    fileAttachmentNotFound: 'File attachment not found',
  },
};

const INLINE_MIME_TYPES_SET = new Set([
  'application/pdf',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/opus',
  'audio/mp4',
  'audio/x-aac',
  'video/mp4',
  'video/ogg',
  'video/webm',
]);

module.exports = {
  inputs: {
    id: {
      ...idInput,
      required: true,
    },
  },

  exits: {
    fileAttachmentNotFound: {
      responseType: 'notFound',
    },
  },

  async fn(inputs, exits) {
    const { currentUser } = this.req;

    const { attachment, board, project } = await sails.helpers.attachments
      .getPathToProjectById(inputs.id)
      .intercept('pathNotFound', () => Errors.FILE_ATTACHMENT_NOT_FOUND);

    if (attachment.type !== Attachment.Types.FILE) {
      throw Errors.FILE_ATTACHMENT_NOT_FOUND;
    }

    if (!(await hasBoardRead(currentUser, board.id, project))) {
      throw Errors.FILE_ATTACHMENT_NOT_FOUND;
    }

    const fileManager = sails.hooks['file-manager'].getInstance();

    let readStream;
    let headers;

    try {
      [readStream, headers] = await fileManager.read(
        `${sails.config.custom.attachmentsPathSegment}/${attachment.data.uploadedFileId}/${attachment.data.filename}`,
        {
          withHeaders: true,
        },
      );
    } catch (error) {
      throw Errors.FILE_ATTACHMENT_NOT_FOUND;
    }

    if (attachment.data.mimeType) {
      headers['Content-Type'] = attachment.data.mimeType;
    }
    if (!INLINE_MIME_TYPES_SET.has(attachment.data.mimeType) && !attachment.data.image) {
      headers['Content-Disposition'] = 'attachment';
    }

    this.res.set({
      ...headers,
      'Cache-Control': 'private, no-store, no-transform',
    });

    readStream.on('error', () => {
      if (this.res.headersSent) {
        this.res.destroy();
      } else {
        throw Errors.FILE_ATTACHMENT_NOT_FOUND;
      }
    });

    return exits.success(readStream);
  },
};
