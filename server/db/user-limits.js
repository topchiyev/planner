const { collection, sessionOptions } = require('./mongo');

// Create/reactivate and limit changes all write this document before counting
// users, preventing write skew across separate account documents.
const lockAndGetActiveLimit = async () => {
  const config = await collection('internal_config').findOneAndUpdate(
    { _id: '1' },
    { $inc: { user_limit_revision: 1 } },
    { ...sessionOptions(), returnDocument: 'after' },
  );
  return config.active_users_limit;
};

const deactivateExcessUsers = async (limit, adminEmail, db) => {
  const users = db ? db.collection('user_account') : collection('user_account');
  const filter = { is_deactivated: false };
  const overflow = await users
    .aggregate(
      [
        { $match: filter },
        {
          $project: {
            priority: {
              $switch: {
                branches: [
                  { case: { $eq: ['$email', { $literal: adminEmail || null }] }, then: 0 },
                  { case: { $eq: ['$role', 'admin'] }, then: 1 },
                ],
                default: 2,
              },
            },
          },
        },
        { $sort: { priority: 1, _id: 1 } },
        { $skip: Math.max(0, limit) },
      ],
      sessionOptions(),
    )
    .toArray();
  const ids = overflow.map(({ _id: id }) => id);
  if (ids.length) {
    await users.updateMany(
      { ...filter, _id: { $in: ids } },
      {
        $set: { is_deactivated: true },
      },
      sessionOptions(),
    );
  }
  return ids;
};

module.exports = { lockAndGetActiveLimit, deactivateExcessUsers };
