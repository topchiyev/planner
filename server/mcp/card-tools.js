// Controller definitions are loaded after Sails has installed its model globals.
/* eslint-disable global-require */
const { z } = require('zod');

const { kinds } = require('../utils/ticketing');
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
const ticketKind = z.enum(kinds).optional();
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
    description:
      'Create a card. Explicit ticketKind required on ticket-enabled boards. Reuse the same retry key for the same request.',
    action: () => require('../api/controllers/cards/create'),
    type: 'card',
    schema: z.strictObject({
      ...editable,
      ticketKind,
      dueDate: dueDate.optional(),
      listId: id,
      type: cardType,
      name,
      position,
      idempotencyKey,
    }),
    destructive: false,
  }),
  writeTool({
    name: 'edit_card',
    type: 'card',
    description: 'Set card fields without changing the card placement.',
    action: cardUpdate,
    schema: z.strictObject({ id, ...editable }),
  }),
  writeTool({
    name: 'set_card_subscription',
    description: 'Subscribe or unsubscribe the connected user to updates on one card.',
    action: cardUpdate,
    schema: z.strictObject({ id, isSubscribed: z.boolean() }),
    destructive: false,
  }),
  writeTool({
    name: 'set_card_cover',
    description:
      'Use an image file attached to this card as its cover. Pass null to clear the cover.',
    action: cardUpdate,
    schema: z.strictObject({ id, coverAttachmentId: id.nullable() }),
  }),
  writeTool({
    name: 'set_card_stopwatch',
    description:
      'Start, stop, set elapsed seconds, or clear a stopwatch. Only set takes totalSeconds and preserves running state.',
    action: cardUpdate,
    schema: z.strictObject({
      id,
      action: z.enum(['start', 'stop', 'set', 'clear']),
      totalSeconds: z.number().int().nonnegative().optional(),
    }),
    async prepare(user, { id: cardId, action, totalSeconds }) {
      if ((action === 'set') !== (totalSeconds !== undefined)) {
        throw fail('Supply totalSeconds only for set.');
      }
      const { card } = await editableCardPath(user, cardId);
      const { startedAt, total = 0 } = card.stopwatch || {};
      const now = new Date();
      let stopwatch = null;
      if (action === 'start') {
        if (startedAt) throw fail('Stopwatch is already running.');
        stopwatch = { startedAt: now.toISOString(), total };
      } else if (action === 'stop') {
        if (!startedAt) throw fail('Stopwatch is not running.');
        const elapsed = Math.max(0, Math.floor((now - new Date(startedAt)) / 1000));
        stopwatch = { startedAt: null, total: total + elapsed };
      } else if (action === 'set') {
        stopwatch = { startedAt: startedAt ? now.toISOString() : null, total: totalSeconds };
      }
      return { id: cardId, stopwatch };
    },
  }),
  writeTool({
    name: 'rename_attachment',
    description:
      'Rename a file or link attachment on an editable card. This changes its display name only.',
    action: () => require('../api/controllers/attachments/update'),
    schema: z.strictObject({ id, name: z.string().trim().min(1).max(128) }),
  }),
  writeTool({
    name: 'delete_attachment',
    description:
      'Permanently delete one file or link by attachment ID. This does not delete the card.',
    action: () => require('../api/controllers/attachments/delete'),
    schema: z.strictObject({ id }),
  }),
  writeTool({
    name: 'duplicate_card',
    description:
      'Copy a Generic card. Choose ticketKind on a ticket-enabled destination. Tickets cannot be copied.',
    action: () => require('../api/controllers/cards/duplicate'),
    type: 'card',
    schema: z.strictObject({
      id,
      ...moveTo,
      listId: id.optional(),
      name: name.optional(),
      ticketKind,
      idempotencyKey,
    }),
    destructive: false,
  }),
  writeTool({
    name: 'move_card',
    type: 'card',
    description:
      'Move one card to a list. Supply boardId for cross-board moves (Generic cards only).',
    action: cardUpdate,
    schema: z.strictObject({ id, ...moveTo }),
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
