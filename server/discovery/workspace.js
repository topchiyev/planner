const { z } = require('zod');

const { collection, sessionOptions } = require('../db/mongo');
const { isId } = require('../utils/validators');
const { getProjectReadScope } = require('../utils/workspace-access');
const { scope } = require('./access');
const { check } = require('./errors');

const transitions = {
  draft: ['active', 'archived'],
  active: ['completed', 'archived'],
  completed: ['active', 'archived'],
};

const settings = async (ctx, data) => {
  const { discovery, isManager } = ctx;
  check(isManager, 403, 'Manager required');
  const fields = Object.keys(data);
  check(fields.length > 0);
  const changes = {};
  fields.forEach((field) => {
    check(['title', 'description', 'objective', 'scope', 'status'].includes(field));
    const value = data[field];
    check(typeof value === 'string' && value.length <= (field === 'title' ? 256 : 65536));
    changes[field] = field === 'title' ? value.trim() : value;
    check(field !== 'title' || !!changes.title);
  });

  const { status } = discovery;
  check(status !== 'archived', 409, 'Archived');
  if (changes.status !== undefined && changes.status !== status) {
    check(transitions[status].includes(changes.status), 409, 'Invalid status transition');
    if (status === 'completed' && changes.status === 'active') changes.outstandingQuestionIds = [];
    if (changes.status === 'completed') {
      const questions = await ctx.all('question', {
        state: { $in: ['open', 'answered', 'clarification'] },
      });
      changes.outstandingQuestionIds = questions.map(({ id }) => id);
    }
  }
  Object.assign(discovery, changes);
  return changes;
};

// Snapshot reads alone do not conflict with a concurrent move, removal or
// deactivation. Take a write lock, leaving no extra fields after commit.
const lock = async (name, filter) => {
  const options = sessionOptions();
  check(options.session?.inTransaction(), 500, 'Transaction required');
  const target = collection(name);
  const result = await target.updateOne(filter, { $set: { _discoveryLock: true } }, options);
  check(result.matchedCount, 404, 'Record not found');
  await target.updateOne(filter, { $unset: { _discoveryLock: '' } }, options);
};

const validateId = (id) => check(typeof id === 'string' && isId(id));

const addMember = async (ctx, { userId }) => {
  validateId(userId);
  check(ctx.isManager && (userId === ctx.user.id || ctx.canInvite), 403, 'Cannot invite');
  await lock('user_account', { _id: userId, is_deactivated: false });
  const [existing] = await ctx.all('member', { userId });
  check(!existing, 409, 'Already a member');
  const member = await ctx.put('member', {
    userId,
    projectId: ctx.discovery.projectId,
  });
  if (userId !== ctx.user.id) ctx.alert([userId], 'invite', {});
  // Keep the membership key in the journal; public history uses the user ID.
  return { ...member, id: userId };
};

const roleDescriptionInput = z.strictObject({
  userId: z.string().refine(isId),
  roleDescription: z
    .string()
    .trim()
    .refine((text) => Array.from(text).length <= 1000),
});

const setMemberRoleDescription = async (ctx, data) => {
  const parsed = roleDescriptionInput.safeParse(data);
  check(parsed.success);
  const { userId, roleDescription } = parsed.data;
  await ctx.updateMemberDescription(userId, roleDescription);
  return { id: userId };
};

const removeMember = async (ctx, { userId }) => {
  validateId(userId);
  check(ctx.isManager || (ctx.isMember && userId === ctx.user.id), 403, 'Cannot remove member');
  const [member] = await ctx.all('member', { userId });
  check(member, 404, 'Member not found');
  await ctx.remove('member', member.id);
  return { userId };
};

const changeLink = async (ctx, cardId, adding) => {
  validateId(cardId);
  check(ctx.isMember, 403, 'Membership required');
  check(ctx.discovery.status !== 'archived', 409, 'Archived');
  const { projectId } = ctx.discovery;
  const card = await Card.findOne(cardId).select(['boardId', 'listId']);
  check(card, 404, 'Record not found');
  const { boardId, listId } = card;
  // withAuthority locks the current role and any manager grant.
  await lock('project', { _id: projectId });
  if (!ctx.isManager && ctx.user.role !== User.Roles.ADMIN) {
    await lock('board_membership', {
      project_id: projectId,
      board_id: boardId,
      user_id: ctx.user.id,
    });
  }
  await lock('board', { _id: boardId, project_id: projectId });
  await lock('list', {
    _id: listId,
    board_id: boardId,
    type: { $ne: List.Types.TRASH },
  });
  await lock('card', { _id: cardId, board_id: boardId, list_id: listId });
  const [existing] = await ctx.all('link', { cardId });
  if (adding) {
    check(!existing, 409, 'Already linked');
    return ctx.put('link', { cardId });
  }
  check(existing, 404, 'Link not found');
  await ctx.remove('link', existing.id);
  return { cardId };
};

const cardPage = async (projectId, ids, permitted) => {
  const cards = await Card.find({ id: ids }).select([
    'id',
    'boardId',
    'listId',
    'name',
    'ticketCode',
  ]);
  if (!cards.length) return [];
  const boardIds = [...new Set(cards.map(({ boardId }) => boardId))].filter(
    (id) => !permitted || permitted.has(id),
  );
  if (!boardIds.length) return [];
  const boards = await Board.find({ projectId, id: boardIds }).select(['id']);
  if (!boards.length) return [];
  const lists = await List.find({
    boardId: boards.map(({ id }) => id),
    id: cards.map(({ listId }) => listId),
    type: { '!=': List.Types.TRASH },
  }).select(['id', 'boardId']);
  const boardByList = new Map(lists.map((list) => [list.id, list.boardId]));
  return cards
    .filter((card) => boardByList.get(card.listId) === card.boardId)
    .map(({ id, name, ticketCode }) => ({ id, name, ticketCode }));
};

// Callers authorize the Discovery separately. Historical references need
// today's board access and placement, not a row in discovery_link.
const visibleCards = async (user, projectId, ids) => {
  validateId(projectId);
  check(Array.isArray(ids));
  ids.forEach(validateId);
  if (!ids.length) return [];
  const currentUser = await User.qm.getOneById(user.id, {
    withDeactivated: false,
  });
  check(currentUser, 404, 'Discovery not found');
  const project = await Project.qm.getOneById(projectId);
  if (!project) return [];
  const { full, memberships } = await getProjectReadScope(currentUser, project);
  const permitted = full ? null : new Set(memberships.map(({ boardId }) => boardId));
  const distinct = [...new Set(ids)];
  const result = [];
  for (let start = 0; start < distinct.length; start += 100) {
    // eslint-disable-next-line no-await-in-loop
    const page = await cardPage(projectId, distinct.slice(start, start + 100), permitted);
    result.push(...page);
  }
  return result;
};

const links = async (user, discoveryId, projectId) => {
  check(typeof discoveryId === 'string' && discoveryId.length > 0);
  validateId(projectId);
  const { discovery } = await scope(user, discoveryId);
  check(discovery.projectId === projectId, 404, 'Discovery not found');
  const ids = await collection('discovery_link').distinct(
    'cardId',
    { discoveryId },
    sessionOptions(),
  );
  return visibleCards(user, projectId, ids);
};

// A revocation racing the command must retry against fresh authority, even
// when no Discovery membership row changes (role or manager removal).
const withAuthority = (command) => async (ctx, data) => {
  check(data && typeof data === 'object' && !Array.isArray(data));
  await lock('user_account', {
    _id: ctx.user.id,
    role: ctx.user.role,
    is_deactivated: false,
  });
  if (ctx.isManager) {
    await lock('project_manager', {
      project_id: ctx.discovery.projectId,
      user_id: ctx.user.id,
    });
  }
  return command(ctx, data);
};

module.exports = {
  commands: {
    settings: withAuthority(settings),
    addMember: withAuthority(addMember),
    removeMember: withAuthority(removeMember),
    setMemberRoleDescription: withAuthority(setMemberRoleDescription),
    linkCard: withAuthority((ctx, { cardId }) => changeLink(ctx, cardId, true)),
    unlinkCard: withAuthority((ctx, { cardId }) => changeLink(ctx, cardId, false)),
  },
  roleDescriptionInput,
  links,
  visibleCards,
};
