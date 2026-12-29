const { z } = require('zod');

const { list, read } = require('../discovery');
const { id } = require('../discovery/interview-input');
const { sections, filters } = require('../discovery/paged');
const { hash } = require('./oauth-store');
const { READ_SCOPE } = require('./oauth-provider');
const { readCursor } = require('./read-cursor');
const { fail } = require('./write-command');

const token = z.string().min(1).max(4096);
const page = { limit: z.int().min(1).max(50).default(20) };
const target = { discoveryId: id };
const snapshot = { ...target, snapshotId: id.optional() };
const checkpoint = (user, discoveryId) =>
  readCursor(['discovery-checkpoint', user.id, discoveryId]);
const restart = () =>
  fail('Discovery page changed. Restart without a cursor or request a fresh summary.');

// A single record (including historical evidence) can exceed a tool response.
// Chunk the serialized page, re-reading through policy on each call. Expose its
// next position/checkpoint only after the final fragment has arrived.
const reader = (name, description, schema, load) => ({
  name,
  scope: READ_SCOPE,
  description: `${description} Repeat identical inputs with nextCursor as cursor. For jsonPart, concatenate through partComplete:true and parse one JSON page.`,
  schema: { ...schema, cursor: token.optional() },
  async run({ user }, { cursor, ...args }) {
    const codec = readCursor([name, user.id, args]);
    const { state = {}, offset = 0, digest } = cursor ? codec.decode(cursor) : {};
    const { body, next, pinned = state, completed } = await load(user, args, state, offset);
    const json = JSON.stringify(body);
    const nextCursor = next ? codec.encode({ state: next }) : null;
    if (!offset && json.length <= 16384) return { ...body, nextCursor, ...completed };
    const current = hash(json);
    if (offset && current !== digest) throw restart();
    let end = Math.min(offset + 16384, json.length);
    if (end < json.length && json.charCodeAt(end) >= 0xdc00 && json.charCodeAt(end) <= 0xdfff)
      end -= 1;
    const jsonPart = json.slice(offset, end);
    if (end === json.length) return { jsonPart, partComplete: true, nextCursor, ...completed };
    return {
      jsonPart,
      partComplete: false,
      nextCursor: codec.encode({ state: pinned, offset: end, digest: current }),
    };
  },
});

const records = async (user, { discoveryId, ...args }, { after }, offset) => {
  const pin =
    args.section === 'members' ||
    (!args.snapshotId && ['topics', 'questions'].includes(args.section));
  // Pre-upgrade first fragments had no signed record position to validate.
  if (pin && offset && !after) throw restart();
  const { items, next, start } = await read(user, discoveryId, {
    view: 'records',
    ...args,
    after,
    includeStart: pin,
  });
  return {
    body: { items },
    pinned: { after: start ?? after },
    next: next != null && { after: next },
  };
};

const changes = async (user, { discoveryId, checkpoint: previous, limit }, state) => {
  const codec = checkpoint(user, discoveryId);
  const afterRevision = codec.decode(previous);
  const { items, next, throughRevision } = await read(user, discoveryId, {
    view: 'changes',
    afterRevision,
    limit,
    ...state,
  });
  return {
    body: {
      items: items.map((entry) => ({
        action: entry.record === null ? 'remove' : 'put',
        ...entry,
      })),
      throughRevision,
    },
    pinned: { ...state, throughRevision },
    next: next != null && { after: next, throughRevision },
    completed: next == null && { checkpoint: codec.encode(throughRevision) },
  };
};

const compare = async (user, { discoveryId, ...args }, { after }) => {
  // Even the first page may need several fragments. Re-read from the
  // signed start of this page, not from a newly resolved live target.
  const { items, counts, next, start } = await read(user, discoveryId, {
    view: 'compare',
    ...args,
    after,
    includeStart: true,
  });
  return {
    body: { items, counts },
    pinned: { after: start },
    next: next != null && { after: next },
  };
};

const discoveryReads = [
  reader(
    'list_discoveries',
    'List permitted investigations, optionally within a project or linked card.',
    { projectId: id.optional(), cardId: id.optional(), ...page },
    async (user, { limit, ...criteria }, { after }) => {
      const { items, next } = await list(user, criteria, { limit, after });
      return { body: { items }, next: next != null && { after: next } };
    },
  ),
  reader(
    'get_discovery',
    'Read summary and progress. Live summaries include a checkpoint and eligibilityToken for previewed assignments and publication. Use list_discovery_records for detail.',
    snapshot,
    async (user, { discoveryId, snapshotId }) => {
      const { item, progress, eligibilityToken } = await read(user, discoveryId, {
        view: 'summary',
        snapshotId,
      });
      return {
        body: { item, progress, ...(!snapshotId && { eligibilityToken }) },
        completed: !snapshotId && {
          checkpoint: checkpoint(user, discoveryId).encode(item.revision),
        },
      };
    },
  ),
  reader(
    'list_discovery_records',
    'Read shared records including live member eligibility, topic defaults, question respondents and coverage. Filter questions by global state/review, topic or parent (null for roots), answers by question, comments by answer.',
    {
      ...snapshot,
      section: z.enum(sections),
      topicId: id.optional(),
      parentId: id.nullable().optional(),
      questionId: id.optional(),
      answerId: id.optional(),
      filter: z.enum(filters).optional(),
      ...page,
    },
    records,
  ),
  reader(
    'list_discovery_pending_responses',
    'List live directed work by participant, optionally for one eligible user ID. Limit counts question/person pairs; groups may continue on the next page. Restart on content or eligibility changes.',
    {
      ...target,
      participantId: id.optional(),
      limit: z.int().min(1).max(100).default(20),
    },
    async (user, { discoveryId, ...args }, { after }) => {
      const { items, next, start } = await read(user, discoveryId, {
        view: 'pending',
        ...args,
        after,
      });
      return {
        body: { items },
        pinned: { after: start },
        next: next && { after: next },
      };
    },
  ),
  reader(
    'get_discovery_history',
    'Read permitted versions of one shared entity. Use the user ID for members and the card ID for links.',
    {
      ...target,
      kind: z.enum([
        'discovery',
        'member',
        'link',
        'topic',
        'question',
        'answer',
        'comment',
        'source',
        'document',
        'snapshot',
      ]),
      entityId: id,
      ...page,
    },
    async (user, { discoveryId, ...args }, state) => {
      const { items, next } = await read(user, discoveryId, {
        view: 'history',
        ...args,
        ...state,
      });
      return { body: { items }, next: next != null && { after: next } };
    },
  ),
  reader(
    'get_discovery_changes',
    'Poll committed changes since a summary or completed poll. Save the new checkpoint only after the final page.',
    { ...target, checkpoint: token, ...page },
    changes,
  ),
  reader(
    'compare_discovery_snapshots',
    'Compare a snapshot to another snapshot or to current state pinned at the first page.',
    { ...target, snapshotId: id, toSnapshotId: id.optional(), ...page },
    compare,
  ),
];

module.exports = { discoveryReads };
