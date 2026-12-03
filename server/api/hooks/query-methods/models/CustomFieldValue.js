/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { collection, generateIds, sessionOptions } = require('../../../../db/mongo');

const { makeRowToModelTransformer } = require('../helpers');

const transformRowToModel = makeRowToModelTransformer(CustomFieldValue);

const defaultFind = (criteria, { customFieldGroupIdOrIds } = {}) => {
  if (customFieldGroupIdOrIds) {
    criteria.customFieldGroupId = customFieldGroupIdOrIds; // eslint-disable-line no-param-reassign
  }

  return CustomFieldValue.find(criteria).sort('id');
};

/* Query methods */

const create = (arrayOfValues) => CustomFieldValue.createEach(arrayOfValues).fetch();

const createOrUpdateOne = async (values) => {
  const filter = {
    card_id: values.cardId,
    custom_field_group_id: values.customFieldGroupId,
    custom_field_id: values.customFieldId,
  };
  const now = new Date();
  const target = collection('custom_field_value');
  const options = { ...sessionOptions(), returnDocument: 'after' };
  const update = { $set: { content: values.content, updated_at: now } };
  const updated = await target.findOneAndUpdate(filter, update, options);
  if (updated) return transformRowToModel(updated);

  const [id] = await generateIds(1);
  const created = {
    _id: id,
    ...filter,
    content: values.content,
    created_at: now,
    updated_at: null,
  };
  try {
    await target.insertOne(created, sessionOptions());
    return transformRowToModel(created);
  } catch (error) {
    // Another writer may have inserted the same card/group/field first.
    if (error.code !== 11000) throw error;
    return transformRowToModel(await target.findOneAndUpdate(filter, update, options));
  }
};

const getByIds = (ids) => defaultFind(ids);

const getByCardId = (cardId, { customFieldGroupIdOrIds } = {}) =>
  defaultFind(
    {
      cardId,
    },
    { customFieldGroupIdOrIds },
  );

const getByCardIds = (cardIds, { customFieldGroupIdOrIds } = {}) =>
  defaultFind(
    {
      cardId: cardIds,
    },
    { customFieldGroupIdOrIds },
  );

const getByCustomFieldGroupId = (customFieldGroupId) =>
  defaultFind({
    customFieldGroupId,
  });

const getOneByCardIdAndCustomFieldGroupIdAndCustomFieldId = (
  cardId,
  customFieldGroupId,
  customFieldId,
) =>
  CustomFieldValue.findOne({
    cardId,
    customFieldGroupId,
    customFieldId,
  });

const updateOne = (criteria, values) => CustomFieldValue.updateOne(criteria).set({ ...values });

// eslint-disable-next-line no-underscore-dangle
const delete_ = (criteria) => CustomFieldValue.destroy(criteria).fetch();

const deleteOne = (criteria) => CustomFieldValue.destroyOne(criteria);

module.exports = {
  create,
  createOrUpdateOne,
  getByIds,
  getByCardId,
  getByCardIds,
  getByCustomFieldGroupId,
  getOneByCardIdAndCustomFieldGroupIdAndCustomFieldId,
  updateOne,
  deleteOne,
  delete: delete_,
};
