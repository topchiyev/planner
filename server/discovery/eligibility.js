const { createHmac } = require('node:crypto');
const { collection, sessionOptions } = require('../db/mongo');
const { check } = require('./errors');

// A membership can outlive its account. Keep the slot for attribution, but
// never count a missing or paused account as an active participant.
const members = (discoveryId, includeAvatar = false) =>
  collection('discovery_member').aggregate(
    [
      { $match: { discoveryId } },
      { $sort: { userId: 1 } },
      {
        $lookup: {
          from: 'user_account',
          localField: 'userId',
          foreignField: '_id',
          pipeline: [
            {
              $project: {
                name: 1,
                is_deactivated: 1,
                ...(includeAvatar && { 'avatar.uploadedFileId': 1, 'avatar.extension': 1 }),
              },
            },
          ],
          as: 'account',
        },
      },
      { $unwind: { path: '$account', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          userId: 1,
          revision: 1,
          roleDescription: 1,
          name: { $ifNull: ['$account.name', null] },
          eligible: { $eq: ['$account.is_deactivated', false] },
          ...(includeAvatar && { avatar: '$account.avatar' }),
        },
      },
    ],
    { ...sessionOptions(), batchSize: 100 },
  );

// Discovery head CAS covers membership mutations, not a simultaneous account
// change. Acquire real write conflicts in stable order, including paused users
// who might otherwise be reactivated after an Everyone preview.
const lockAccounts = async (ids) => {
  if (!ids.length) return;
  const options = sessionOptions();
  check(options.session?.inTransaction(), 500, 'Transaction required');
  await collection('user_account').bulkWrite(
    ids.map((_id) => ({
      updateOne: { filter: { _id }, update: { $inc: { discovery_guard: 1 } } },
    })),
    options,
  );
};

const roster = async (discoveryId, { lock = false, includeAvatar = false } = {}) => {
  const rows = await members(discoveryId, includeAvatar).toArray();
  if (lock) await lockAccounts(rows.map(({ userId }) => userId));
  return rows;
};

const eligibilityToken = async (userId, discovery, rows) => {
  const digest = createHmac('sha256', sails.config.session.secret);
  digest.update(
    JSON.stringify(['discovery-eligibility', userId, discovery.id, discovery.revision]),
  );
  // Stream from the same ordered projection when paging without a loaded roster.
  // eslint-disable-next-line no-restricted-syntax
  for await (const member of rows || members(discovery.id)) {
    if (member.eligible) digest.update(JSON.stringify([member.userId, member.revision]));
  }
  return digest.digest('base64url');
};

module.exports = { roster, eligibilityToken, lockAccounts };
