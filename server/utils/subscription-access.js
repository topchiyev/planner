const { collection, sessionOptions, transaction } = require('../db/mongo');

// Subscription preferences require actual board membership, not just read access.
// A concurrent membership deletion conflicts with this write and retries either
// the preference or the entire removal (including subscription cleanup).
module.exports = ({ userId, boardId, cardId }, create) =>
  transaction(async () => {
    const card = cardId && (await Card.findOne({ id: cardId }).select(['boardId']));
    const id = cardId ? card?.boardId : boardId;
    if (!id) return null;

    const memberships = collection('board_membership');
    const filter = { board_id: id, user_id: userId };
    const options = sessionOptions();
    const lock = await memberships.updateOne(
      filter,
      { $set: { _subscriptionLock: true } },
      options,
    );
    if (!lock.matchedCount) return null;
    await memberships.updateOne(filter, { $unset: { _subscriptionLock: '' } }, options);
    return create();
  });
