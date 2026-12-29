const mongo = require('../db/mongo');
const { scope } = require('./access');
const { check } = require('./errors');

const types = new Set(['invite', 'publish', 'assign', 'clarify', 'reopen', 'mention', 'comment']);
const collection = () => mongo.collection('discovery_alert');

// Each committed revision contributes at most one immutable event per kind and recipient.
// Keep read events as receipts: a repeated notify must not resurrect dismissed groups.
const notify = async (ctx, alerts) => {
  if (!alerts.length) return;

  const recipients = new Set(alerts.flatMap(({ userIds }) => userIds));
  recipients.delete(ctx.user.id);
  if (!recipients.size) return;
  const members = new Map(
    (await ctx.all('member', { userId: { $in: [...recipients] } })).map((member) => [
      member.userId,
      member,
    ]),
  );
  // Targeting and invitation commands have already locked the relevant accounts.
  const active = new Set(
    await mongo
      .collection('user_account')
      .distinct(
        '_id',
        { _id: { $in: [...members.keys()] }, is_deactivated: false },
        mongo.sessionOptions(),
      ),
  );
  const answerIds = alerts
    .filter(({ data }) => data?.answerId && !data.questionId)
    .map(({ data }) => data.answerId);
  const questions = new Map();
  // Transaction sessions cannot run parallel queries.
  for (let i = 0; i < answerIds.length; i += 1) {
    const id = answerIds[i];
    if (!questions.has(id)) {
      // eslint-disable-next-line no-await-in-loop
      const answer = await ctx.get('answer', id);
      questions.set(id, answer?.questionId);
    }
  }
  const events = new Map();
  alerts.forEach(({ userIds, type, data = {} }) => {
    if (!types.has(type)) return;

    new Set(userIds).forEach((userId) => {
      const member = members.get(userId);
      if (!member || !active.has(userId) || userId === ctx.user.id) return;

      const key = JSON.stringify([ctx.discovery.id, userId, ctx.revision, type]);
      const event = events.get(key) || {
        discoveryId: ctx.discovery.id,
        userId,
        memberId: member.id,
        revision: ctx.revision,
        type,
        isRead: false,
        createdAt: new Date(),
        count: 0,
        topicIds: new Set(),
      };
      event.count += data.count || 1;
      (data.topicIds || []).forEach((id) => event.topicIds.add(id));
      const questionId = data.questionId || questions.get(data.answerId);
      if (questionId) event.questionId = questionId;
      events.set(key, event);
    });
  });

  if (events.size) {
    await collection().bulkWrite(
      Array.from(events, ([id, event]) => ({
        updateOne: {
          filter: { _id: id },
          update: { $setOnInsert: { ...event, topicIds: [...event.topicIds] } },
          upsert: true,
        },
      })),
      mongo.sessionOptions(),
    );
  }
};

const list = async (user) => {
  // Join against the actual membership, not just the user. Leaving and rejoining
  // (even as a full project reader) starts a new inbox for this Discovery.
  const events = await collection()
    .aggregate(
      [
        { $match: { userId: user.id, isRead: false } },
        { $sort: { createdAt: -1, revision: -1 } },
        {
          $lookup: {
            from: 'discovery_member',
            localField: 'memberId',
            foreignField: '_id',
            as: 'member',
          },
        },
        { $unwind: '$member' },
        {
          $match: {
            'member.userId': user.id,
            $expr: {
              $and: [
                { $eq: ['$member.discoveryId', '$discoveryId'] },
                { $gte: ['$revision', '$member.revision'] },
              ],
            },
          },
        },
        {
          $lookup: {
            from: 'discovery',
            localField: 'discoveryId',
            foreignField: '_id',
            as: 'discovery',
          },
        },
        { $unwind: '$discovery' },
        {
          $project: {
            discoveryId: 1,
            title: '$discovery.title',
            type: 1,
            revision: 1,
            count: 1,
            topicIds: 1,
            questionId: 1,
          },
        },
      ],
      mongo.sessionOptions(),
    )
    .toArray();

  const groups = new Map();
  events.forEach(({ discoveryId, title, type, revision, count, topicIds, questionId }) => {
    const key = JSON.stringify([discoveryId, type]);
    const item = groups.get(key) || {
      discoveryId,
      title,
      type,
      revision,
      questionId,
      count: 0,
      topicIds: new Set(),
    };
    item.count += count;
    topicIds.forEach((id) => item.topicIds.add(id));
    if (revision > item.revision) {
      item.revision = revision;
      item.questionId = questionId;
    }
    groups.set(key, item);
  });
  return {
    items: Array.from(groups.values(), (item) => ({
      ...item,
      topicIds: [...item.topicIds],
    })),
  };
};

const read = async (user, discoveryId, throughRevision) => {
  check(typeof discoveryId === 'string' && discoveryId.length > 0);
  check(Number.isSafeInteger(throughRevision) && throughRevision > 0);

  const { discovery, isMember } = await scope(user, discoveryId);
  check(isMember, 404, 'Discovery not found');
  check(throughRevision <= discovery.revision);

  const member = await mongo
    .collection('discovery_member')
    .findOne({ discoveryId, userId: user.id }, mongo.sessionOptions());
  check(member, 404, 'Discovery not found');

  await collection().updateMany(
    {
      discoveryId,
      userId: user.id,
      memberId: member._id,
      revision: { $gte: member.revision, $lte: throughRevision },
      isRead: false,
    },
    { $set: { isRead: true } },
    mongo.sessionOptions(),
  );
  return list(user);
};

module.exports = { notify, list, read };
