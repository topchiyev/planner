/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

// TODO: refactor?

const { transaction } = require('../../../../db/mongo');
const { updateReferences, updateReferenceGroups } = require('../../../../db/file-references');

const defaultFind = (criteria) => Attachment.find(criteria).sort('id');

/* Query methods */

const create = (arrayOfValues) => {
  const files = arrayOfValues.filter(({ type }) => type === Attachment.Types.FILE);
  if (!files.length) return Attachment.createEach(arrayOfValues).fetch();

  return transaction(async () => {
    const referenced = await updateReferenceGroups(files, (item) => item.data.uploadedFileId, 1);
    const ids = new Set(referenced.map((file) => file._id));
    return Attachment.createEach(
      arrayOfValues.filter(
        (item) => item.type !== Attachment.Types.FILE || ids.has(item.data.uploadedFileId),
      ),
    ).fetch();
  });
};

const createOne = (values) => {
  if (values.type !== Attachment.Types.FILE) return Attachment.create({ ...values }).fetch();

  return transaction(async () => {
    if (!(await updateReferences(values.data.uploadedFileId, 1))) {
      throw new Error('uploadedFileNotFound');
    }
    return Attachment.create({ ...values }).fetch();
  });
};

const getByIds = (ids) => defaultFind(ids);

const getByCardId = (cardId) =>
  defaultFind({
    cardId,
  });

const getByCardIds = (cardIds) =>
  defaultFind({
    cardId: cardIds,
  });

const getOneById = (id, { cardId } = {}) => {
  const criteria = {
    id,
  };

  if (cardId) {
    criteria.cardId = cardId;
  }

  return Attachment.findOne(criteria);
};

const update = (criteria, values) => Attachment.update(criteria).set(values).fetch();

const updateOne = (criteria, values) => Attachment.updateOne(criteria).set({ ...values });

// eslint-disable-next-line no-underscore-dangle
const delete_ = (criteria) =>
  transaction(async () => {
    const attachments = await Attachment.destroy(criteria).fetch();
    const files = attachments.filter(({ type }) => type === Attachment.Types.FILE);
    const updated = await updateReferenceGroups(files, (item) => item.data.uploadedFileId, -1);
    return { attachments, uploadedFiles: updated.map(UploadedFile.qm.transformRowToModel) };
  });

const deleteOne = (criteria) =>
  transaction(async () => {
    const attachment = await Attachment.destroyOne(criteria);
    const uploadedFile =
      attachment?.type === Attachment.Types.FILE
        ? UploadedFile.qm.transformRowToModel(
            await updateReferences(attachment.data.uploadedFileId, -1),
          )
        : undefined;
    return { attachment, uploadedFile };
  });

module.exports = {
  create,
  createOne,
  getByIds,
  getByCardId,
  getByCardIds,
  getOneById,
  update,
  updateOne,
  deleteOne,
  delete: delete_,
};
