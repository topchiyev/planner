const { z } = require('zod');

const { cardTools, idempotencyKey } = require('./card-tools');
const { cardDetailTools } = require('./card-detail-tools');
const { WRITE_SCOPE } = require('./oauth-provider');
const { get } = require('./workspace-tools');
const { fail, findMoveReceipt } = require('./write-command');

const commands = new Map(
  [...cardTools, ...cardDetailTools]
    .filter(({ name }) =>
      ['create_card', 'edit_card', 'move_card', 'add_card_comment'].includes(name),
    )
    .map((tool) => [tool.name, tool]),
);
const item = z.discriminatedUnion(
  'operation',
  [...commands.values()].map(({ name, schema }) =>
    z.strictObject({ operation: z.literal(name), ...(schema.shape || schema), idempotencyKey }),
  ),
);

const admit = async (grant, { operation, ...args }) => {
  const { run } = commands.get(operation);
  if (operation === 'edit_card' && Object.keys(args).length === 2) {
    throw fail('Supply at least one field to edit.');
  }
  if (operation !== 'move_card') return (current) => run(current, args);

  const receipt = await findMoveReceipt(grant, args);
  if (receipt) return (current) => receipt(current.user);
  try {
    const { boardId } = await get(grant.user, 'card', args.id);
    if (
      (!args.boardId || args.boardId === boardId) &&
      (await List.findOne({ id: args.listId, boardId }))
    ) {
      return (current) => run(current, args, boardId);
    }
  } catch (error) {
    if (!error.toolMessage) throw error;
  }
  // Another request may have acquired the key while we checked placement.
  const concurrent = await findMoveReceipt(grant, args);
  if (concurrent) return (current) => concurrent(current.user);
  throw fail('Cannot verify a within-board move.');
};

const outcome = async (execute, current) => {
  try {
    const { id, replayed } = await execute(current);
    return { status: replayed ? 'replayed' : 'success', id };
  } catch (error) {
    if (error.toolMessage && !error.uncertain) {
      return { status: 'rejected', error: error.toolMessage };
    }
    return { status: 'unknown', error: 'Check Planner before retrying.' };
  }
};

const bulkCardCommands = (getGrant) => ({
  name: 'bulk_card_commands',
  description:
    'Run 1–20 explicit card commands in order. Moves must stay on the same board. Use distinct idempotencyKey values and preserve them for retries. Inspect every result.',
  scope: WRITE_SCOPE,
  destructive: true,
  schema: z.strictObject({ items: z.array(item).min(1).max(20) }),
  async run(grant, { items }) {
    if (new Set(items.map(({ idempotencyKey: key }) => key)).size !== items.length) {
      throw fail('Each item requires a distinct retry key.');
    }
    const plan = await Promise.all(items.map((entry) => admit(grant, entry)));
    const results = [];
    let current = grant;
    let stopped = 'MCP authorization required.';
    // Each command sees preceding writes. Once revoked, never resume this plan.
    /* eslint-disable no-await-in-loop */
    for (let index = 0; index < plan.length; index += 1) {
      if (current) {
        try {
          const live = await getGrant(grant.id, grant.clientId);
          current = live && { ...grant, user: live.user };
        } catch {
          current = null;
          stopped = 'Could not verify MCP authorization.';
        }
      }
      const result = current
        ? await outcome(plan[index], current)
        : { status: 'unexecuted', error: stopped };
      results.push({ index, ...result });
      sails.log.info('MCP bulk item', {
        userId: grant.user.id,
        tool: items[index].operation,
        index,
        outcome: result.status,
      });
    }
    /* eslint-enable no-await-in-loop */
    return { results };
  },
});

module.exports = { bulkCardCommands };
