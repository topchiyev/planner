/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { transaction } = require('../../../../db/mongo');
const { updateReferences, updateReferenceGroups } = require('../../../../db/file-references');

const defaultFind = (criteria) => BackgroundImage.find(criteria).sort('id');

/* Query methods */

const createOne = (values) =>
  transaction(async () => {
    if (!(await updateReferences(values.uploadedFileId, 1))) {
      throw new Error('uploadedFileNotFound');
    }

    return BackgroundImage.create({ ...values }).fetch();
  });

const getByIds = (ids) => defaultFind(ids);

const getByProjectId = (projectId) =>
  defaultFind({
    projectId,
  });

const getByProjectIds = (projectIds) =>
  defaultFind({
    projectId: projectIds,
  });

const getOneById = (id, { projectId } = {}) => {
  const criteria = {
    id,
  };

  if (projectId) {
    criteria.projectId = projectId;
  }

  return BackgroundImage.findOne(criteria);
};

// eslint-disable-next-line no-underscore-dangle
const delete_ = (criteria) =>
  transaction(async () => {
    const backgroundImages = await BackgroundImage.destroy(criteria).fetch();
    const updated = await updateReferenceGroups(
      backgroundImages,
      (item) => item.uploadedFileId,
      -1,
    );
    return { backgroundImages, uploadedFiles: updated.map(UploadedFile.qm.transformRowToModel) };
  });

const deleteOne = (criteria) =>
  transaction(async () => {
    const backgroundImage = await BackgroundImage.destroyOne(criteria);
    const uploadedFile = backgroundImage
      ? UploadedFile.qm.transformRowToModel(
          await updateReferences(backgroundImage.uploadedFileId, -1),
        )
      : undefined;
    return { backgroundImage, uploadedFile };
  });

module.exports = {
  createOne,
  getByIds,
  getByProjectId,
  getByProjectIds,
  getOneById,
  deleteOne,
  delete: delete_,
};
