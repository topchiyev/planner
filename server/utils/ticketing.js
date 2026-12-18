const { collection, sessionOptions } = require('../db/mongo');

const abbreviations = {
  featureRequest: 'FR',
  changeRequest: 'CR',
  bugFixRequest: 'BG',
};
const kinds = ['generic', ...Object.keys(abbreviations)];

const acceptsKind = (enabled, kind) =>
  enabled ? kinds.includes(kind) : kind === undefined || kind === 'generic';

// Every placement writes the destination list. A concurrent transfer or
// deletion of that list must conflict, not leave cards on the wrong board.
const lockPlacement = async (boardId, listId) => {
  const { matchedCount } = await collection('list').updateOne(
    { _id: listId, board_id: boardId },
    { $inc: { placement_revision: 1 } },
    sessionOptions(),
  );
  return matchedCount === 1;
};

// Run inside the card insert transaction. Generic cards also serialize with
// settings changes and board deletion but never advance a ticket counter.
const issue = async ({ boardId, listId, ticketKind }) => {
  if (ticketKind !== undefined && !kinds.includes(ticketKind)) return null;
  const abbreviation = abbreviations[ticketKind];
  const increments = abbreviation
    ? { [`ticket_counters.${abbreviation}`]: 1 }
    : { placement_revision: 1 };
  const board = await collection('board').findOneAndUpdate(
    { _id: boardId },
    { $inc: increments },
    { ...sessionOptions(), returnDocument: 'after' },
  );
  if (!board || !acceptsKind(board.ticketing_enabled, ticketKind)) return null;
  if (!(await lockPlacement(boardId, listId))) return null;
  if (!abbreviation) return { ticketKind: 'generic' };

  const ticketIndex = board.ticket_counters[abbreviation];
  if (!Number.isSafeInteger(ticketIndex) || !board.ticket_prefix) {
    throw new Error('Invalid ticket register');
  }
  const ticketCode = `${board.ticket_prefix}-${abbreviation}-${String(ticketIndex).padStart(3, '0')}`;
  return { ticketKind, ticketIndex, ticketCode };
};

module.exports = { kinds, acceptsKind, issue, lockPlacement };
