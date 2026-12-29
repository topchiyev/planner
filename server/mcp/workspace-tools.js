const { z } = require('zod');

const {
  getWorkspaceReadScope,
  getReadableBoardIds,
  getProjectReadScope,
  hasBoardRead,
} = require('../utils/workspace-access');
const { kinds } = require('../utils/ticketing');
const { isId } = require('../utils/validators');
const { READ_SCOPE } = require('./oauth-provider');
const { records } = require('./workspace-records');
const { hash } = require('./oauth-store');
const { readCursor } = require('./read-cursor');
const { searchPage } = require('./search-page');

const cursorInput = z.string().min(1).max(512).optional();
const textFields = ['description', 'text', 'content'];

const ticketPattern = /^[A-Z][A-Z0-9]{0,15}-(?:FR|CR|BG)-[0-9]{3,16}$/;
const recordType = z.enum(Object.keys(records));
const id = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine(isId, 'Expected a Planner ID.');
const baseFields = (row, selected) =>
  Object.fromEntries(
    selected.filter((field) => Object.hasOwn(row, field)).map((field) => [field, row[field]]),
  );
const fail = (toolMessage) => Object.assign(new Error(toolMessage), { toolMessage });
const model = (type) => sails.models[records[type].model];
const findRecord = (type, recordId) => model(type).findOne(recordId);
const link = (route, value) =>
  `${sails.config.custom.baseUrl.replace(/\/+$/, '')}/${route}/${value}`;

const authorizeRead = async (type, row, user) => {
  if (!row) return null;
  switch (type) {
    case 'project': {
      const result = await getProjectReadScope(user, row);
      return result.allowed || result.discoveryMember
        ? { url: link('projects', row.id), ...result }
        : null;
    }
    case 'board': {
      const project = await findRecord('project', row.projectId);
      return project && (await hasBoardRead(user, row.id, project))
        ? { url: link('boards', row.id) }
        : null;
    }
    case 'notification': {
      if (row.userId !== user.id) return null;
      const card = row.cardId && (await findRecord('card', row.cardId));
      const scope = await authorizeRead('card', card, user);
      return scope && card.boardId === row.boardId ? { url: scope.url, cardId: card.id } : null;
    }
    case 'card': {
      const list = await findRecord('list', row.listId);
      if (!list || list.boardId !== row.boardId) return null;
      const scope = await authorizeRead('list', list, user);
      return scope ? { url: link('cards', row.id), boardId: row.boardId } : null;
    }
    default: {
      // Parent pointers are stored by the relevant Planner operation. If a
      // referenced parent does not exist, the child must not become visible.
      const parent = Object.entries(records[type].parents).find(([, field]) => row[field]);
      if (!parent) return null;
      const [parentType, field] = parent;
      const scope = await authorizeRead(parentType, await findRecord(parentType, row[field]), user);
      if (!scope || (parentType === 'project' && !scope.allowed)) return null;
      return records[type].route ? { url: link(records[type].route, row.id) } : scope;
    }
  }
};

const shellOnly = (type, scope) => type === 'project' && !scope.full && !scope.memberships.length;

const present = async (type, row, scope, textLimit = 16384) => {
  if (shellOnly(type, scope)) return { id: row.id, name: row.name, url: scope.url };
  const values = baseFields(row, records[type].fields);
  const truncated = [];
  textFields.forEach((field) => {
    if (typeof values[field] === 'string' && values[field].length > textLimit) {
      values[field] = values[field].slice(0, textLimit);
      truncated.push(field);
    }
  });
  if (['board_member', 'project_manager', 'card_assignee'].includes(type)) {
    const member = await sails.models.user.findOne(row.userId).select(['name']);
    if (member) values.name = member.name;
  }
  if (type === 'card') {
    values.stopwatch = row.stopwatch ? baseFields(row.stopwatch, ['startedAt', 'total']) : null;
  }
  if (type === 'attachment') {
    values.canBeCover = row.type === Attachment.Types.FILE && !!row.data?.image;
  }
  if (type === 'notification' && scope.cardId) values.cardId = scope.cardId;
  if (type === 'comment') values.boardId = scope.boardId;
  return {
    ...values,
    ...(scope.url && { url: scope.url }),
    ...(truncated.length && { truncated }),
  };
};

const getVisible = async (user, type, row) => {
  const scope = await authorizeRead(type, row, user);
  if (!scope) throw fail('Record not found.');
  const record = await present(type, row, scope);
  if (type === 'card') {
    record.isSubscribed = await sails.helpers.users.isCardSubscriber(user.id, row.id);
  }
  return record;
};

const get = async (user, type, recordId) =>
  getVisible(user, type, await findRecord(type, recordId));

const listCriteria = async (user, type, parent) => {
  if (type === 'project') {
    const { fullProjectIds, memberOrManagedProjectIds, discoveryProjectIds } =
      await getWorkspaceReadScope(user);
    return {
      id: [...new Set([...fullProjectIds, ...memberOrManagedProjectIds, ...discoveryProjectIds])],
    };
  }
  if (type === 'notification') {
    return { userId: user.id, boardId: await getReadableBoardIds(user) };
  }

  const field = parent && records[type].parents[parent.type];
  if (!field) throw fail('A compatible parent record is required.');
  const scope = await authorizeRead(parent.type, await findRecord(parent.type, parent.id), user);
  if (!scope || shellOnly(parent.type, scope)) throw fail('Record not found.');
  if (type === 'board' && !scope.full) {
    return { [field]: parent.id, id: scope.memberships.map(({ boardId }) => boardId) };
  }
  return { [field]: parent.id };
};

const page = async (user, type, criteria, limit, afterId) => {
  const scopedCriteria = afterId ? { and: [criteria, { id: { '>': afterId } }] } : criteria;
  const rows = await model(type)
    .find(scopedCriteria)
    .sort('id ASC')
    .limit(limit + 1);
  const items = [];
  // Recheck resolved parents on every page, including for nested records.
  // eslint-disable-next-line no-restricted-syntax
  for (const row of rows.slice(0, limit)) {
    // eslint-disable-next-line no-await-in-loop
    const scope = await authorizeRead(type, row, user);
    // eslint-disable-next-line no-await-in-loop
    if (scope) items.push(await present(type, row, scope, 512));
  }
  return { items, nextAfterId: rows.length > limit ? rows[limit - 1].id : null };
};

const nameOrTicket = (query) => {
  const name = { name: { contains: query } };
  const ticketCode = query.toUpperCase();
  return ticketPattern.test(ticketCode) ? { or: [name, { ticketCode }] } : name;
};

const searchScopes = async (user, boardId) => {
  if (boardId) {
    await get(user, 'board', boardId);
    return { card: { board_id: boardId } };
  }
  const { fullProjectIds, memberOrManagedProjectIds, partialBoards, discoveryProjectIds } =
    await getWorkspaceReadScope(user);
  const ids = [
    ...new Set([...fullProjectIds, ...memberOrManagedProjectIds, ...discoveryProjectIds]),
  ];
  const boardCriteria = {
    or: [{ projectId: fullProjectIds }, { id: partialBoards.map(({ id: v }) => v) }],
  };
  const fullBoards = await sails.models.board.find(boardCriteria).select(['id']);
  const boards = { $in: fullBoards.map(({ id: v }) => v) };
  return { project: { _id: { $in: ids } }, board: { _id: boards }, card: { board_id: boards } };
};

const excerpt = (value, pattern) => {
  const offset = pattern ? Math.max(0, value.search(pattern) - 128) : 0;
  const start = offset && value.codePointAt(offset - 1) > 0xffff ? offset + 1 : offset;
  const end = start + 512;
  return value.slice(start, value.codePointAt(end - 1) > 0xffff ? end - 1 : end);
};

const search = async ({ user, id: grantId }, { query, boardId, includeContent, cursor }) => {
  const scopes = await searchScopes(user, boardId);
  if (includeContent) scopes.comment = scopes.card;
  const continuation = readCursor(['search', grantId, query, boardId, includeContent]);
  const positions = cursor ? continuation.decode(cursor) : {};
  const pattern = new RegExp(_.escapeRegExp(query), 'iu');
  const upper = query.toUpperCase();
  const ticketCode = ticketPattern.test(upper) ? upper : undefined;
  const pages = await Promise.all(
    Object.entries(scopes).map(async ([type, criteria]) => {
      if (positions[type] === null) return [];
      const { ids, next } = await searchPage(
        type,
        criteria,
        { pattern, ticketCode, includeContent },
        positions[type],
      );
      positions[type] = next;
      const rows = await model(type).find({ id: ids }).sort('id ASC');
      const hits = await Promise.all(
        rows.map(async (row) => {
          const scope = await authorizeRead(type, row, user);
          if (!scope || (boardId && scope.boardId !== boardId)) return null;
          const common = { id: `${type}:${row.id}`, url: scope.url };
          if (type === 'comment') {
            return {
              ...common,
              title: `Comment on card ${row.cardId}`,
              cardId: row.cardId,
              boardId: scope.boardId,
              text: excerpt(row.text, pattern),
            };
          }
          return {
            ...common,
            title: row.name,
            ...(type === 'card' && baseFields(row, ['boardId', 'listId', 'ticketCode'])),
            text:
              !shellOnly(type, scope) && row.description
                ? excerpt(row.description, includeContent && type === 'card' && pattern)
                : row.name,
          };
        }),
      );
      return hits.filter(Boolean);
    }),
  );
  const nextCursor = Object.values(positions).some(Boolean) ? continuation.encode(positions) : null;
  return { results: pages.flat(), nextCursor };
};

const readText = async ({ user, id: grantId }, { type, id: recordId, field, cursor }) => {
  if (!records[type].fields.includes(field)) throw fail('Unsupported text field.');
  const row = await findRecord(type, recordId);
  const scope = await authorizeRead(type, row, user);
  if (!scope || shellOnly(type, scope)) throw fail('Record not found.');
  const value = row[field] ?? '';
  const continuation = readCursor(['text', grantId, type, recordId, field, hash(value)]);
  const start = cursor ? continuation.decode(cursor) : 0;
  let end = start;
  for (let count = 0; count < 8192 && end < value.length; count += 1) {
    end += value.codePointAt(end) > 0xffff ? 2 : 1;
  }
  return {
    text: value.slice(start, end),
    nextCursor: end < value.length ? continuation.encode(end) : null,
  };
};

const workspaceTools = [
  {
    name: 'list_records',
    scope: READ_SCOPE,
    description:
      'List visible Planner records of a given type. Provide the parent for nested types.',
    schema: {
      type: recordType,
      parent: z.object({ type: recordType, id }).optional(),
      limit: z.number().int().min(1).max(50).default(25),
      afterId: id.optional(),
    },
    async run({ user }, { type, parent, limit, afterId }) {
      return page(user, type, await listCriteria(user, type, parent), limit, afterId);
    },
  },
  {
    name: 'get_record',
    scope: READ_SCOPE,
    description: 'Get one visible Planner record by type and ID.',
    schema: { type: recordType, id },
    async run({ user }, { type, id: recordId }) {
      return get(user, type, recordId);
    },
  },
  {
    name: 'list_board_cards',
    scope: READ_SCOPE,
    description:
      'Page through cards on one board. Defaults to active and closed lists; choose archive, trash or all explicitly. Filter by list, ticket kind, name or exact ticket code.',
    schema: z.strictObject({
      boardId: id,
      listId: id.optional(),
      scope: z.enum(['board', 'archive', 'trash', 'all']).default('board'),
      ticketKind: z.enum(kinds).optional(),
      query: z.string().trim().min(1).max(128).optional(),
      limit: z.number().int().min(1).max(50).default(25),
      afterId: id.optional(),
    }),
    async run({ user }, { boardId, listId, scope, ticketKind, query, limit, afterId }) {
      await get(user, 'board', boardId);
      const criteria = { boardId };
      if (listId) criteria.id = listId;
      if (scope !== 'all') criteria.type = scope === 'board' ? List.KANBAN_TYPES : scope;
      const lists = await List.find(criteria).select(['id']);
      if (!lists.length) return { items: [], nextAfterId: null };
      const filters = [{ boardId, listId: lists.map((list) => list.id) }];
      // Legacy Generic cards may have no ticket_kind field at all.
      if (ticketKind)
        filters.push(ticketKind === 'generic' ? { ticketCode: null } : { ticketKind });
      if (query) filters.push(nameOrTicket(query));
      return page(user, 'card', { and: filters }, limit, afterId);
    },
  },
  {
    name: 'get_card_by_ticket',
    scope: READ_SCOPE,
    description:
      'Get an exact ticket on a specified board. Codes can repeat across boards. Use search first if the board ID is unknown.',
    schema: { boardId: id, ticketCode: z.string().trim().toUpperCase().regex(ticketPattern) },
    async run({ user }, { boardId, ticketCode }) {
      return getVisible(user, 'card', await Card.findOne({ boardId, ticketCode }));
    },
  },
  {
    name: 'search',
    scope: READ_SCOPE,
    description:
      'Search visible names or exact ticket codes. Check boardId for repeated codes. Optional boardId restricts to cards on that board. includeContent also searches descriptions and comments. Repeat with nextCursor as cursor until null.',
    schema: {
      query: z
        .string()
        .trim()
        .min(1)
        .max(128)
        .refine((value) => !value.includes('\0')),
      boardId: id.optional(),
      includeContent: z.boolean().default(false),
      cursor: cursorInput,
    },
    run: search,
  },
  {
    name: 'read_record_text',
    scope: READ_SCOPE,
    description:
      'Read a complete visible text field from the start in up to 8192 code points per call. Use a numeric-string ID. Pass nextCursor as cursor until null; restart if stale.',
    schema: { type: recordType, id, field: z.enum(textFields), cursor: cursorInput },
    run: readText,
  },
  {
    name: 'fetch',
    scope: READ_SCOPE,
    description: 'Fetch a Planner search result by its typed ID.',
    schema: {
      id: z
        .string()
        .regex(/^(project|board|card|comment):[1-9][0-9]{0,18}$/)
        .refine((value) => isId(value.split(':')[1] || ''), 'Expected a typed Planner ID.'),
    },
    async run({ user }, { id: typedId }) {
      const [type, recordId] = typedId.split(':');
      const row = await get(user, type, recordId);
      return {
        id: typedId,
        title: type === 'comment' ? `Comment on card ${row.cardId}` : row.name,
        text: row.text ?? (row.description || row.name),
        url: row.url,
        ...(row.truncated && { truncated: row.truncated }),
        metadata: baseFields(row, [
          'cardId',
          'projectId',
          'boardId',
          'listId',
          'dueDate',
          'ticketCode',
          'ticketKind',
          'ticketIndex',
        ]),
      };
    },
  },
];

module.exports = { workspaceTools, authorizeRead, get };
