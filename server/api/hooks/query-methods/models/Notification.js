/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { collection, sessionOptions, transaction } = require('../../../../db/mongo');

const LIMIT = 100;

const defaultFind = (criteria) => Notification.find(criteria).sort('id DESC');

/* Query methods */

const capUnread = async (userId) => {
  // Serialize cap enforcement for the same recipient. Otherwise two
  // transactions can insert into separate documents from the same snapshot.
  await collection('user_account').updateOne(
    { _id: userId },
    {
      $inc: { notification_revision: 1 },
    },
    sessionOptions(),
  );
  const filter = { user_id: userId, is_read: false };
  const overflow = await collection('notification')
    .find(filter, {
      ...sessionOptions(),
      projection: { _id: 1 },
    })
    .sort({ _id: -1 })
    .skip(LIMIT)
    .toArray();
  if (overflow.length) {
    await collection('notification').updateMany(
      { ...filter, _id: { $in: overflow.map(({ _id }) => _id) } },
      { $set: { is_read: true } },
      sessionOptions(),
    );
  }
};

const create = (arrayOfValues) =>
  transaction(async () => {
    const notifications = await Notification.createEach(arrayOfValues).fetch();
    const userIds = sails.helpers.utils.mapRecords(notifications, 'userId', true, true);
    // eslint-disable-next-line no-restricted-syntax
    for (const userId of userIds.sort()) {
      // eslint-disable-next-line no-await-in-loop
      await capUnread(userId);
    }
    return notifications;
  });

const createOne = (values) => {
  if (!values.userId) return Notification.create({ ...values }).fetch();

  return transaction(async () => {
    const notification = await Notification.create({ ...values }).fetch();
    await capUnread(values.userId);
    return notification;
  });
};

const getByIds = (ids) => defaultFind(ids);

const getUnreadByUserId = (userId) =>
  defaultFind({
    userId,
    isRead: false,
  });

const getOneById = (id, { userId } = {}) => {
  const criteria = {
    id,
  };

  if (userId) {
    criteria.userId = userId;
  }

  return Notification.findOne(criteria);
};

const update = (criteria, values) => Notification.update(criteria).set(values).fetch();

const updateOne = (criteria, values) => Notification.updateOne(criteria).set({ ...values });

// eslint-disable-next-line no-underscore-dangle
const delete_ = (criteria) => Notification.destroy(criteria).fetch();

module.exports = {
  create,
  createOne,
  getByIds,
  getUnreadByUserId,
  getOneById,
  update,
  updateOne,
  delete: delete_,
};
