/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { Long } = require('mongodb');

const { collection, sessionOptions, transaction } = require('../../../../db/mongo');

const { makeRowToModelTransformer } = require('../helpers');

const COLUMN_NAME_BY_TYPE = {
  [UploadedFile.Types.USER_AVATAR]: 'user_avatars',
  [UploadedFile.Types.BACKGROUND_IMAGE]: 'background_images',
  [UploadedFile.Types.ATTACHMENT]: 'attachments',
};

const transform = makeRowToModelTransformer(UploadedFile);
const transformRowToModel = (row) =>
  row ? { ...transform(row), size: String(row.size) } : undefined;

const updateStorage = ({ size, type }, direction) => {
  const delta = Long.fromString(size).multiply(Long.fromNumber(direction));
  return collection('storage_usage').updateOne(
    { _id: StorageUsage.MAIN_ID },
    {
      $inc: { total: delta, [COLUMN_NAME_BY_TYPE[type]]: delta },
      $set: { updated_at: new Date() },
    },
    sessionOptions(),
  );
};

const createOne = (values) =>
  transaction(async () => {
    const uploadedFile = await UploadedFile.create({ ...values }).fetch();
    await updateStorage(uploadedFile, 1);
    return uploadedFile;
  });

const deleteOne = (criteria) =>
  transaction(async () => {
    const uploadedFile = await UploadedFile.destroyOne(criteria);
    if (uploadedFile) await updateStorage(uploadedFile, -1);
    return uploadedFile;
  });

module.exports = {
  createOne,
  deleteOne,

  transformRowToModel,
};
