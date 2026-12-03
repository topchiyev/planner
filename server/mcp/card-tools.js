// Controller definitions are loaded after Sails has installed its model globals.
/* eslint-disable global-require */
const { z } = require('zod');

const { isId, isDueDate } = require('../utils/validators');
const { writeTool, fail } = require('./write-command');

const id = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine(isId);
const idempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/);
const name = z.string().trim().min(1).max(1024);
const position = z.number().min(0).max(Number.MAX_SAFE_INTEGER);
const moveTo = { boardId: id.optional(), listId: id, position };
const cardType = z.enum(['project', 'story']);
const dueDate = z.string().max(64).refine(isDueDate);
const editable = {
  type: cardType.optional(),
  name: name.optional(),
  description: z.string().min(1).max(32768).nullable().optional(),
  dueDate: dueDate.nullable().optional(),
  isDueCompleted: z.boolean().nullable().optional(),
};

const cardUpdate = () => require('../api/controllers/cards/update');

const editableCardPath = async (user, cardId) => {
  const path = await sails.helpers.cards
    .getPathToProjectById(cardId)
    .tolerate('pathNotFound', () => null);
  if (!path) throw fail('Record not found.');
  const membership = await BoardMembership.qm.getOneByBoardIdAndUserId(path.board.id, user.id);
  if (!membership) throw fail('Record not found.');
  if (membership.role !== BoardMembership.Roles.EDITOR) throw fail('Not enough rights.');
  return path;
};

const transition = (nameSuffix, listType) =>
  writeTool({
    name: `${nameSuffix}_card`,
    description: `Move one card to the board's ${listType} list. This does not permanently delete it.`,
    action: cardUpdate,
    schema: { id },
    async prepare(user, { id: cardId }) {
      const { board, list } = await editableCardPath(user, cardId);
      const target = await List.findOne({ boardId: board.id, type: listType });
      if (!target) throw fail('Record not found.');
      if (list.id === target.id) throw fail('Card is already in the requested list.');
      return { id: cardId, listId: target.id };
    },
  });

const cardTools = [
  writeTool({
    name: 'create_card',
    description: 'Create one card in a list. Reuse the same retry key for the same request.',
    action: () => require('../api/controllers/cards/create'),
    type: 'card',
    schema: {
      ...editable,
      dueDate: dueDate.optional(),
      listId: id,
      type: cardType,
      name,
      position,
      idempotencyKey,
    },
    destructive: false,
  }),
  writeTool({
    name: 'edit_card',
    description: 'Set card fields without changing the card placement.',
    action: cardUpdate,
    schema: { id, ...editable },
  }),
  writeTool({
    name: 'duplicate_card',
    description: 'Duplicate one card using Planner’s duplication rules.',
    action: () => require('../api/controllers/cards/duplicate'),
    type: 'card',
    schema: { id, ...moveTo, listId: id.optional(), name: name.optional(), idempotencyKey },
    destructive: false,
  }),
  writeTool({
    name: 'move_card',
    description:
      'Move one card to a list. Supply the destination board ID when moving between boards.',
    action: cardUpdate,
    schema: { id, ...moveTo },
  }),
  writeTool({
    name: 'reorder_card',
    description: 'Set the position of one card within its current list.',
    action: cardUpdate,
    schema: { id, position },
  }),
  transition('archive', 'archive'),
  transition('trash', 'trash'),
  writeTool({
    name: 'restore_card',
    description:
      'Restore one archived or trashed card into its previous list, or a specified list on the same board.',
    action: cardUpdate,
    schema: { id, listId: id.optional(), position },
    async prepare(user, { id: cardId, listId, position: nextPosition }) {
      const { card, board, list } = await editableCardPath(user, cardId);
      if (![List.Types.ARCHIVE, List.Types.TRASH].includes(list.type)) {
        throw fail('Card is not archived or in Trash.');
      }
      const targetId = listId || card.prevListId;
      if (!targetId) throw fail('Specify a destination list.');
      const target = await List.findOne({ id: targetId, boardId: board.id });
      if (!target || !List.FINITE_TYPES.includes(target.type)) throw fail('Record not found.');
      return { id: cardId, listId: target.id, position: nextPosition };
    },
  }),
];

module.exports = { cardTools, editableCardPath, id, idempotencyKey, position, name };
