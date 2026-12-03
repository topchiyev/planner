/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { collection, sessionOptions, transaction } = require('../../../../db/mongo');

const incrementComments = (cardId, delta) =>
  collection('card').updateOne(
    { _id: cardId },
    { $inc: { comments_total: delta }, $set: { updated_at: new Date() } },
    sessionOptions(),
  );

const LIMIT = 50;

const defaultFind = (criteria, { limit } = {}) =>
  Comment.find(criteria).sort('id DESC').limit(limit);

/* Query methods */

const createOne = (values) =>
  transaction(async () => {
    const { matchedCount } = await incrementComments(values.cardId, 1);
    if (!matchedCount) throw new Error('cardNotFound');
    return Comment.create({ ...values }).fetch();
  });

const getByIds = (ids) => defaultFind(ids);

const getByCardId = (cardId, { beforeId } = {}) => {
  const criteria = {
    cardId,
  };

  if (beforeId) {
    criteria.id = {
      '<': beforeId,
    };
  }

  return defaultFind(criteria, { limit: LIMIT });
};

const getOneById = (id) => Comment.findOne(id);

const update = (criteria, values) => Comment.update(criteria).set(values).fetch();

const updateOne = (criteria, values) => Comment.updateOne(criteria).set({ ...values });

// eslint-disable-next-line no-underscore-dangle
const delete_ = (criteria) =>
  transaction(async () => {
    const comments = await Comment.destroy(criteria).fetch();
    const byCard = _.groupBy(comments, 'cardId');
    // eslint-disable-next-line no-restricted-syntax
    for (const [cardId, group] of Object.entries(byCard)) {
      // eslint-disable-next-line no-await-in-loop
      await incrementComments(cardId, -group.length);
    }
    return comments;
  });

const deleteOne = (criteria) =>
  transaction(async () => {
    const comment = await Comment.destroyOne(criteria);
    if (comment) {
      const { matchedCount } = await incrementComments(comment.cardId, -1);
      if (!matchedCount) throw new Error('cardNotFound');
    }
    return comment;
  });

module.exports = {
  createOne,
  getByIds,
  getByCardId,
  getOneById,
  update,
  updateOne,
  deleteOne,
  delete: delete_,
};
