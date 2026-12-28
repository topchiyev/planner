/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { collection } = require('../../../db/mongo');
const { Types } = require('../../models/UploadedFile');

const PATH_SEGMENT_BY_TYPE = {
  [Types.USER_AVATAR]: sails.config.custom.userAvatarsPathSegment,
  [Types.BACKGROUND_IMAGE]: sails.config.custom.backgroundImagesPathSegment,
  [Types.ATTACHMENT]: sails.config.custom.attachmentsPathSegment,
};

const remove = async ({ id, type }) => {
  // Check committed state, not just a caller's copy. Null is terminal in
  // db/file-references; zero is still eligible for a new reference.
  const pending = await collection('uploaded_file').findOne({
    _id: id,
    type,
    references_total: { $type: 'null' },
  });
  if (!pending) return;

  const fileManager = sails.hooks['file-manager'].getInstance();
  await fileManager.deleteDir(`${PATH_SEGMENT_BY_TYPE[type]}/${id}`);
  await UploadedFile.qm.deleteOne({ id, referencesTotal: null });
};

module.exports = {
  sync: true,

  inputs: {
    uploadedFileOrUploadedFiles: {
      type: 'ref',
      required: true,
    },
  },

  fn(inputs) {
    const uploadedFiles = _.isPlainObject(inputs.uploadedFileOrUploadedFiles)
      ? [inputs.uploadedFileOrUploadedFiles]
      : inputs.uploadedFileOrUploadedFiles;

    // Callers dispatch synchronously after commit. Observe each rejection
    // independently and leave the terminal row (and quota) for retry.
    uploadedFiles.forEach((uploadedFile) => {
      if (uploadedFile.referencesTotal !== null) {
        return;
      }

      remove(uploadedFile).catch((error) => {
        sails.log.error('Uploaded file cleanup failed', uploadedFile.id, error);
      });
    });
  },
};
