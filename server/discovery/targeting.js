const { roster, eligibilityToken, lockAccounts } = require('./eligibility');
const { check } = require('./errors');

// A transaction retry gets a fresh context. Collect dependencies across the
// batch, then guard them once in roster order before committing the snapshot.
const targeting = (ctx) => {
  let members;
  let token;
  const required = new Set();
  const guard = (ids) => ids.forEach((id) => required.add(id));
  const lock = async () => {
    if (!members) return;
    // The command already holds the actor lock. Include inactive candidates:
    // a concurrent reactivation can change delivery without moving the head.
    await lockAccounts([...members.keys()].filter((id) => id !== ctx.user.id && required.has(id)));
  };
  const load = async () => {
    if (!members) {
      const rows = await roster(ctx.discovery.id);
      members = new Map(rows.map((row) => [row.userId, row]));
    }
    return members;
  };
  const preview = async (expected) => {
    if (expected === undefined) return;
    if (!token) {
      const current = await load();
      guard([...current.keys()]);
      token = await eligibilityToken(ctx.user.id, ctx.discovery, [...current.values()]);
    }
    check(token === expected, 409, 'Respondents changed; refresh');
  };

  // Inputs have no revisions. Stored selections must match every original slot;
  // never bind a missing or stale reference to a replacement membership.
  const bind = async (selection, stored = false) => {
    if (selection.mode !== 'selected') return selection;
    const current = await load();
    guard(selection.userIds);
    const membershipRevisions = selection.userIds.map((id, index) => {
      const member = current.get(id);
      check(
        member?.eligible && (!stored || member.revision === selection.membershipRevisions?.[index]),
        400,
        'Select active Discovery members only',
      );
      return member.revision;
    });
    return { ...selection, membershipRevisions };
  };
  const topics = new Map();
  const inherit = async (topicId) => {
    if (!topics.has(topicId)) topics.set(topicId, await ctx.get('topic', topicId));
    const topic = topics.get(topicId);
    check(topic, 404, 'Unknown topic');
    return {
      respondents: await bind(topic.defaultRespondents ?? { mode: 'everyone' }, true),
      respondentSource: { topicId, revision: topic.revision },
    };
  };
  const freeze = async ({ respondents = { mode: 'everyone' }, topicId }) =>
    respondents.mode === 'topic'
      ? inherit(topicId)
      : { respondents: await bind(respondents, true), respondentSource: null };

  // HTTP returns command results directly, including nested batch results. A
  // move or wording-only save may preserve unavailable slots without locking.
  const publicResult = async (result) => {
    let current = members;
    if (
      !current &&
      [result]
        .flat(2)
        .some(
          (row) =>
            row.respondents?.mode === 'selected' || row.defaultRespondents?.mode === 'selected',
        )
    ) {
      const rows = await roster(ctx.discovery.id);
      current = new Map(rows.map((row) => [row.userId, row]));
    }
    const project = (row) => {
      if (Array.isArray(row)) return row.map(project);
      const copy = { ...row };
      ['defaultRespondents', 'respondents', 'clarification'].forEach((key) => {
        if (!row[key]) return;
        const { membershipRevisions, ...value } = row[key];
        if (value.mode === 'selected') {
          value.unavailableUserIds = value.userIds.filter((id, i) => {
            const member = current.get(id);
            return !member?.eligible || member.revision !== membershipRevisions?.[i];
          });
        }
        copy[key] = value;
      });
      return copy;
    };
    return project(result);
  };
  return { load, guard, lock, preview, bind, inherit, freeze, publicResult };
};

module.exports = targeting;
