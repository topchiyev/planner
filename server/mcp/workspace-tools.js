const { z } = require('zod');

const {
  getWorkspaceReadScope,
  getProjectReadScope,
  hasBoardRead,
} = require('../utils/workspace-access');
const { isId } = require('../utils/validators');
const { READ_SCOPE } = require('./oauth-provider');
const { records } = require('./workspace-records');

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
      return result.allowed ? { url: link('projects', row.id), ...result } : null;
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
      return scope ? { url: scope.url, cardId: card.id } : {};
    }
    case 'card': {
      const list = await findRecord('list', row.listId);
      if (!list || list.boardId !== row.boardId) return null;
      const scope = await authorizeRead('list', list, user);
      return scope ? { url: link('cards', row.id) } : null;
    }
    default: {
      // Parent pointers are stored by the relevant Planner operation. If a
      // referenced parent does not exist, the child must not become visible.
      const parent = Object.entries(records[type].parents).find(([, field]) => row[field]);
      if (!parent) return null;
      const [parentType, field] = parent;
      const scope = await authorizeRead(parentType, await findRecord(parentType, row[field]), user);
      if (!scope) return null;
      return records[type].route ? { url: link(records[type].route, row.id) } : scope;
    }
  }
};

const present = async (type, row, scope, textLimit = 16384) => {
  const values = baseFields(row, records[type].fields);
  const truncated = [];
  ['description', 'text', 'content'].forEach((field) => {
    if (typeof values[field] === 'string' && values[field].length > textLimit) {
      values[field] = values[field].slice(0, textLimit);
      truncated.push(field);
    }
  });
  if (['board_member', 'project_manager', 'card_assignee'].includes(type)) {
    const member = await sails.models.user.findOne(row.userId).select(['name']);
    if (member) values.name = member.name;
  }
  if (type === 'notification' && scope.cardId) values.cardId = scope.cardId;
  return {
    ...values,
    ...(scope.url && { url: scope.url }),
    ...(truncated.length && { truncated }),
  };
};

const get = async (user, type, recordId) => {
  const row = await findRecord(type, recordId);
  const scope = await authorizeRead(type, row, user);
  if (!scope) throw fail('Record not found.');
  return present(type, row, scope);
};

const listCriteria = async (user, type, parent) => {
  if (type === 'project') {
    const { fullProjectIds, memberOrManagedProjectIds } = await getWorkspaceReadScope(user);
    return { id: [...new Set([...fullProjectIds, ...memberOrManagedProjectIds])] };
  }
  if (type === 'notification') return { userId: user.id };

  const field = parent && records[type].parents[parent.type];
  if (!field) throw fail('A compatible parent record is required.');
  const scope = await authorizeRead(parent.type, await findRecord(parent.type, parent.id), user);
  if (!scope) throw fail('Record not found.');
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

const search = async (user, query) => {
  const { fullProjectIds, memberOrManagedProjectIds, partialBoards } =
    await getWorkspaceReadScope(user);
  const ids = [...new Set([...fullProjectIds, ...memberOrManagedProjectIds])];
  const boardCriteria = {
    or: [{ projectId: fullProjectIds }, { id: partialBoards.map(({ id: v }) => v) }],
  };
  const fullBoards = await sails.models.board.find(boardCriteria).select(['id']);
  const cardCriteria = { boardId: fullBoards.map(({ id: v }) => v) };
  const scopes = { project: { id: ids }, board: boardCriteria, card: cardCriteria };
  const pages = await Promise.all(
    Object.entries(scopes).map(async ([type, criteria]) => {
      const results = await page(
        user,
        type,
        { and: [criteria, { name: { contains: query } }] },
        15,
      );
      return results.items.map((row) => ({
        id: `${type}:${row.id}`,
        title: row.name,
        url: row.url,
        text: row.description?.slice(0, 1000) || row.name,
      }));
    }),
  );
  return { results: pages.flat() };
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
    name: 'search',
    scope: READ_SCOPE,
    description: 'Search the names of visible Planner projects, boards, and cards.',
    schema: { query: z.string().trim().min(1).max(128) },
    async run({ user }, { query }) {
      return search(user, query);
    },
  },
  {
    name: 'fetch',
    scope: READ_SCOPE,
    description: 'Fetch a Planner search result by its typed ID.',
    schema: {
      id: z
        .string()
        .regex(/^(project|board|card):[1-9][0-9]{0,18}$/)
        .refine((value) => isId(value.split(':')[1] || ''), 'Expected a typed Planner ID.'),
    },
    async run({ user }, { id: typedId }) {
      const [type, recordId] = typedId.split(':');
      const row = await get(user, type, recordId);
      return {
        id: typedId,
        title: row.name,
        text: row.description || row.name,
        url: row.url,
        metadata: baseFields(row, ['projectId', 'boardId', 'listId', 'dueDate']),
      };
    },
  },
];

module.exports = { workspaceTools, authorizeRead, get };
