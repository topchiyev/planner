/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { transaction } = require('../../../../db/mongo');
const { updateReferences } = require('../../../../db/file-references');
const { lockAndGetActiveLimit } = require('../../../../db/user-limits');

const hasAvatarChanged = (avatar, prevAvatar) => {
  if (!avatar && !prevAvatar) {
    return false;
  }

  if (!avatar || !prevAvatar) {
    return true;
  }

  return avatar.uploadedFileId !== prevAvatar.uploadedFileId;
};

const defaultFind = (criteria) => User.find(criteria).sort('id');

/* Query methods */

const ensureActiveCapacity = async () => {
  const limit = await lockAndGetActiveLimit();
  if (limit !== null && (await User.count({ isDeactivated: false })) >= limit) {
    throw new Error('activeLimitReached');
  }
};

const createOne = (values) =>
  transaction(async () => {
    await ensureActiveCapacity();
    return User.create({ ...values }).fetch();
  });

const getByIds = (ids, { withDeactivated = true } = {}) => {
  const criteria = {
    id: ids,
  };

  if (!withDeactivated) {
    criteria.isDeactivated = false;
  }

  return defaultFind(criteria);
};

const getAll = ({ roleOrRoles, isDeactivated } = {}) =>
  defaultFind({
    isDeactivated,
    role: roleOrRoles,
  });

const getOneById = (id, { withDeactivated = true } = {}) => {
  const criteria = {
    id,
  };

  if (!withDeactivated) {
    criteria.isDeactivated = false;
  }

  return User.findOne(criteria);
};

const getOneByEmail = (email) =>
  User.findOne({
    email: email.toLowerCase(),
  });

const getOneActiveByEmailOrUsername = (emailOrUsername) => {
  const fieldName = emailOrUsername.includes('@') ? 'email' : 'username';

  return User.findOne({
    [fieldName]: emailOrUsername.toLowerCase(),
    isDeactivated: false,
  });
};

const getOneActiveByApiKeyHash = (apiKeyHash) =>
  User.findOne({
    apiKeyHash,
    isDeactivated: false,
  });

const updateOne = async (criteria, values) => {
  if (values.avatar === undefined && values.isDeactivated !== false) {
    return { user: await User.updateOne(criteria).set({ ...values }) };
  }

  return transaction(async () => {
    const prev = await User.findOne(criteria);
    if (!prev) return { user: null };
    if (values.isDeactivated === false && prev.isDeactivated) {
      await ensureActiveCapacity();
    }

    const user = await User.updateOne(criteria).set({ ...values });
    let uploadedFile;
    if (values.avatar !== undefined && hasAvatarChanged(user.avatar, prev.avatar)) {
      if (prev.avatar) {
        uploadedFile = UploadedFile.qm.transformRowToModel(
          await updateReferences(prev.avatar.uploadedFileId, -1),
        );
      }
      if (user.avatar && !(await updateReferences(user.avatar.uploadedFileId, 1))) {
        throw new Error('uploadedFileNotFound');
      }
    }

    return { user, uploadedFile };
  });
};

const deleteOne = (criteria) =>
  transaction(async () => {
    const user = await User.destroyOne(criteria);
    const uploadedFile = user?.avatar
      ? UploadedFile.qm.transformRowToModel(await updateReferences(user.avatar.uploadedFileId, -1))
      : undefined;
    return { user, uploadedFile };
  });

module.exports = {
  createOne,
  getByIds,
  getAll,
  getOneById,
  getOneByEmail,
  getOneActiveByEmailOrUsername,
  getOneActiveByApiKeyHash,
  updateOne,
  deleteOne,
};
