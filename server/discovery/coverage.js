/* eslint-disable no-await-in-loop -- Reads share one MongoDB transaction. */
const { collection, sessionOptions } = require('../db/mongo');
const { check } = require('./errors');

const everyone = { mode: 'everyone' };
const unresolved = ['open', 'answered', 'clarification'];
const identity = (userId, revision) => `${userId}:${revision}`;

// Creation revisions are private even on command results and intermediate batch events.
const selection = (value, available = () => true) => {
  if (!value) return { ...everyone };
  const { membershipRevisions, ...result } = value;
  if (value.userIds) {
    result.unavailableUserIds = value.userIds.filter(
      (id, index) => !available(id, membershipRevisions?.[index]),
    );
  }
  return result;
};

const projectRecord = (kind, row, available) => {
  if (!row) return row;
  if (kind === 'member') {
    const { userId, roleDescription } = row;
    return { id: userId, ...(roleDescription && { roleDescription }) };
  }
  if (kind === 'topic') {
    return {
      ...row,
      defaultRespondents: selection(row.defaultRespondents, available),
    };
  }
  if (kind !== 'question') return row;
  return {
    ...row,
    respondents: selection(row.respondents, available),
    clarification: row.clarification ? selection(row.clarification, available) : null,
  };
};

const publicRecord = (kind, row) => projectRecord(kind, row);

// A missing account is unavailable, not a reason to drop a membership from the page.
const accountStages = (historical, internal = false) => [
  {
    $lookup: {
      from: 'user_account',
      localField: 'userId',
      foreignField: '_id',
      as: 'account',
      pipeline: [{ $project: { name: 1, is_deactivated: 1 } }],
    },
  },
  { $unwind: { path: '$account', preserveNullAndEmptyArrays: true } },
  {
    $project: {
      _id: 0,
      ...(internal
        ? { userId: 1, revision: 1 }
        : {
            id: '$userId',
            name: { $ifNull: ['$account.name', '$userId'] },
            // Grouping a missing snapshot field with $first produces null.
            roleDescription: { $ifNull: ['$roleDescription', '$$REMOVE'] },
          }),
      ...(!historical && {
        eligible: {
          $eq: [{ $ifNull: ['$account.is_deactivated', true] }, false],
        },
      }),
    },
  },
];

const capturedDiscovery = async (discoveryId, revision) => {
  const version = await collection('discovery_version').findOne(
    { discoveryId, kind: 'discovery', revision: { $lte: revision } },
    {
      ...sessionOptions(),
      sort: { revision: -1, ordinal: -1 },
      projection: { record: 1 },
    },
  );
  check(version?.record, 404, 'Revision not found');
  return { ...version.record, revision };
};

const aggregate = (name, pipeline) =>
  collection(name)
    .aggregate(pipeline, { ...sessionOptions(), allowDiskUse: true })
    .toArray();

const defaults = async (discoveryId, questions, revision) => {
  const ids = [
    ...new Set(questions.filter((q) => q.respondents?.mode === 'topic').map((q) => q.topicId)),
  ];
  if (!ids.length) return [];
  if (revision == null) {
    return aggregate('discovery_topic', [
      { $match: { discoveryId, _id: { $in: ids } } },
      { $project: { id: '$_id', defaultRespondents: 1 } },
    ]);
  }
  return aggregate('discovery_version', [
    {
      $match: {
        discoveryId,
        kind: 'topic',
        entityId: { $in: ids },
        revision: { $lte: revision },
      },
    },
    { $sort: { revision: -1, ordinal: -1 } },
    {
      $group: {
        _id: '$entityId',
        defaultRespondents: { $first: '$record.defaultRespondents' },
      },
    },
    { $project: { id: '$_id', defaultRespondents: 1 } },
  ]);
};

// Only the join and tombstone bound membership. Description edits keep the original start.
// Fetch only referenced incarnations, never the history of every rejoin by a user.
const intervals = async (discoveryId, revision, selections, members) => {
  const current = new Map(
    members?.map((m) => [identity(m.userId, m.revision), m.eligible !== false]),
  );
  const missing = new Set();
  selections.forEach((value) =>
    value?.membershipRevisions?.forEach((start, i) => {
      if (start <= revision && !current.has(identity(value.userIds[i], start))) missing.add(start);
    }),
  );
  const ends = new Map();
  if (missing.size) {
    const starts = await collection('discovery_version')
      .find(
        {
          discoveryId,
          kind: 'member',
          revision: { $in: [...missing] },
          memberChange: { $exists: false },
          'record.userId': { $exists: true },
        },
        {
          ...sessionOptions(),
          projection: { entityId: 1, revision: 1, 'record.userId': 1 },
        },
      )
      .toArray();
    const keys = new Map(
      starts.map((event) => [event.entityId, identity(event.record.userId, event.revision)]),
    );
    const removals = await collection('discovery_version')
      .find(
        {
          discoveryId,
          kind: 'member',
          entityId: { $in: [...keys.keys()] },
          record: null,
          revision: { $lte: revision },
        },
        { ...sessionOptions(), projection: { entityId: 1, revision: 1 } },
      )
      .toArray();
    removals.forEach((event) => ends.set(keys.get(event.entityId), event.revision));
    // Historical availability means membership only; account status was never journaled.
    if (!members) keys.forEach((key) => current.set(key, !ends.has(key)));
  }
  return {
    available: (id, start) => current.get(identity(id, start)) === true,
    cutoff: (id, start) => {
      const end = ends.get(identity(id, start));
      return end ? end - 1 : revision;
    },
  };
};

const pageMembers = async (discoveryId, selections) => {
  const ids = [...new Set(selections.flatMap((value) => value?.userIds || []))];
  if (!ids.length) return [];
  return aggregate('discovery_member', [
    { $match: { discoveryId, userId: { $in: ids } } },
    ...accountStages(false, true),
  ]);
};

const answerKey = ({ questionId, promptVersion, userId }) =>
  `${questionId}:${promptVersion}:${userId}`;

const pageAnswers = (discoveryId, requests) => {
  const projection = {
    questionId: 1,
    userId: 1,
    promptVersion: 1,
    revision: 1,
  };
  const filters = requests.map(({ questionId, promptVersion, userIds }) => ({
    questionId,
    promptVersion,
    userId: { $in: userIds },
  }));
  return aggregate('discovery_answer', [
    { $match: { discoveryId, $or: filters } },
    { $project: { ...projection, id: '$_id' } },
  ]);
};

// Seed one bounded batch from the Discovery head. Each lookup can seek backwards
// on (discoveryId, kind, entityId, revision) and stop at the first qualifying edit.
const rewindPipeline = (discoveryId, requests) => [
  { $match: { _id: discoveryId } },
  { $project: { request: { $literal: requests } } },
  { $unwind: '$request' },
  {
    $lookup: {
      from: 'discovery_version',
      let: { id: '$request.id', cutoff: '$request.cutoff' },
      pipeline: [
        {
          $match: {
            discoveryId,
            kind: 'answer',
            $expr: {
              $and: [{ $eq: ['$entityId', '$$id'] }, { $lte: ['$revision', '$$cutoff'] }],
            },
          },
        },
        { $sort: { revision: -1 } },
        { $limit: 1 },
        { $project: { _id: 0, revision: 1 } },
      ],
      as: 'answer',
    },
  },
  { $project: { request: 1, revision: { $first: '$answer.revision' } } },
];

// The author's answer ID is stable across revisions and rejoins. Use the unique
// submission index for page reads, then rewind only overwritten responses. One
// answer can have different cutoffs for the primary and clarification slots.
const submissions = async (discoveryId, requests, answers) => {
  const rows = answers || (await pageAnswers(discoveryId, requests));
  const latest = new Map(rows.map((answer) => [answerKey(answer), answer]));
  const rewind = new Map();
  requests.forEach(({ questionId, promptVersion, userIds, cutoffs }) => {
    userIds.forEach((userId, i) => {
      const answer = latest.get(answerKey({ questionId, promptVersion, userId }));
      if (!answer || answer.revision <= cutoffs[i]) return;
      rewind.set(identity(answer.id, cutoffs[i]), { id: answer.id, cutoff: cutoffs[i] });
    });
  });
  const previous = new Map();
  const lookups = [...rewind.values()];
  for (let start = 0; start < lookups.length; start += 100) {
    const pipeline = rewindPipeline(discoveryId, lookups.slice(start, start + 100));
    const versions = await aggregate('discovery', pipeline);
    versions.forEach(({ request: { id, cutoff }, revision }) =>
      previous.set(identity(id, cutoff), revision),
    );
  }
  return (key, cutoff) => {
    const answer = latest.get(answerKey(key));
    if (!answer || answer.revision <= cutoff) return answer?.revision;
    return previous.get(identity(answer.id, cutoff));
  };
};

// Full workspace/snapshot reads already have the related rows. Paged reads
// hydrate only the referenced defaults, memberships and submitted answers.
const project = async (
  discovery,
  { topics = [], questions = [], members, answers },
  historical = false,
) => {
  const { id, revision } = discovery;
  const related = topics.length
    ? topics
    : await defaults(id, questions, historical ? revision : null);
  const byTopic = new Map(related.map((topic) => [topic.id, topic.defaultRespondents || everyone]));
  const effective = questions.map((q) =>
    q.respondents?.mode === 'topic' ? byTopic.get(q.topicId) : q.respondents,
  );
  const selections = [
    ...topics.map((topic) => topic.defaultRespondents),
    ...effective,
    ...questions.map((q) => q.clarification),
  ];
  const roster = members ?? (historical ? undefined : await pageMembers(id, selections));
  const { available, cutoff } = await intervals(id, revision, selections, roster);
  const requests = [];
  const request = (q, value) => {
    if (!value?.userIds) return null;
    const { userIds, membershipRevisions } = value;
    const entry = {
      questionId: q.id,
      promptVersion: q.promptVersion,
      userIds,
      cutoffs: userIds.map((userId, i) => cutoff(userId, membershipRevisions?.[i])),
    };
    if (q.state !== 'draft') requests.push(entry);
    return entry;
  };
  const slots = questions.map((q, i) => ({
    expected: request(q, effective[i]),
    clarification:
      q.clarification?.promptVersion === q.promptVersion ? request(q, q.clarification) : null,
  }));
  const submitted = requests.length ? await submissions(id, requests, answers) : () => undefined;
  return {
    topics: topics.map((topic) => projectRecord('topic', topic, available)),
    questions: questions.map((q, i) => {
      const active = discovery.status === 'active' && unresolved.includes(q.state);
      const statuses = (entry, value, baseline = 0) =>
        entry?.userIds.map((userId, index) => {
          const eligible = available(userId, value.membershipRevisions?.[index]);
          const answered =
            q.state !== 'draft' && submitted({ ...entry, userId }, entry.cutoffs[index]) > baseline;
          return {
            userId,
            answered,
            available: eligible,
            pending: active && eligible && !answered,
          };
        }) || [];
      return {
        ...projectRecord('question', q, available),
        effectiveRespondents: selection(effective[i], available),
        coverage: {
          expected: statuses(slots[i].expected, effective[i]),
          clarification: statuses(
            slots[i].clarification,
            q.clarification,
            q.clarification?.revision,
          ),
        },
      };
    }),
  };
};

// Only replace the public result bodies, never the journal records used for classification.
const projectEvents = async (discoveryId, revision, events, field) => {
  const questions = events.filter((event) => event.kind === 'question' && event[field]);
  const topics = events.filter((event) => event.kind === 'topic' && event[field]);
  if (!questions.length && !topics.length) return;
  const discovery = await capturedDiscovery(discoveryId, revision);
  // Event pages need not include the related topic or its final version.
  if (questions.length) {
    const result = await project(
      discovery,
      { questions: questions.map((event) => event[field]) },
      true,
    );
    questions.forEach((event, index) => {
      Object.assign(event, { [field]: result.questions[index] });
    });
  }
  if (topics.length) {
    const result = await project(discovery, { topics: topics.map((event) => event[field]) }, true);
    topics.forEach((event, index) => {
      Object.assign(event, { [field]: result.topics[index] });
    });
  }
};

module.exports = {
  publicRecord,
  project,
  projectEvents,
  accountStages,
  capturedDiscovery,
  rewindPipeline,
};
