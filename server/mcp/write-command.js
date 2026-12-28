const Machine = require('machine');

const { collection } = require('../db/mongo');
const { hash } = require('./oauth-store');
const { WRITE_SCOPE } = require('./oauth-provider');
const { get } = require('./workspace-tools');

const fail = (toolMessage, status) =>
  Object.assign(new Error(toolMessage), { toolMessage, status });
const rejection = (message) => Object.assign(fail(message), { commandRejected: true });
const machines = new WeakMap();

const runAction = async (action, user, inputs, tool, expectedBoardId) => {
  let machine = machines.get(action);
  if (!machine) {
    machine = Machine.build({
      identity: tool.replaceAll('_', '-'),
      implementationType: 'classical',
      inputs: action.inputs,
      exits: action.exits,
      fn: action.fn,
    });
    machines.set(action, machine);
  }
  try {
    return await machine(inputs).meta({ req: { currentUser: user, expectedBoardId } });
  } catch (error) {
    const responseType =
      error.code &&
      Object.hasOwn(action.exits, error.code) &&
      action.exits[error.code].responseType;
    if (responseType === 'notFound') throw rejection('Record not found.');
    if (responseType === 'forbidden') throw rejection('Not enough rights.');
    if (error.code === 'E_INVALID_ARGINS' || responseType === 'unprocessableEntity') {
      throw rejection('Invalid command inputs or placement.');
    }
    throw error;
  }
};

const keys = () => collection('mcp_command_keys');
const initializeCommandKeys = () => keys().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const commandKey = (grant, tool, idempotencyKey) =>
  hash(JSON.stringify([grant.id, tool, idempotencyKey]));
// Nested Discovery inputs are normalized by strict object schemas before hashing.
const fingerprintOf = (inputs) =>
  hash(JSON.stringify(Object.entries(inputs).sort(([a], [b]) => a.localeCompare(b))));

const replay = async (entry, fingerprint, user, type) => {
  if (entry?.fingerprint !== fingerprint) throw fail('Retry key is already in use.');
  if (entry.rejection) throw fail(entry.rejection);
  if (!entry.recordId) {
    throw Object.assign(
      fail('This request is pending or its outcome is unknown. Check Planner before retrying.'),
      { uncertain: true },
    );
  }
  await get(user, type, entry.recordId);
  return { id: entry.recordId, replayed: true };
};

// A move receipt takes precedence over current placement. Never turn a ledger
// hit into a fresh execution, even if the TTL sweeper runs during admission.
const findMoveReceipt = async (grant, { idempotencyKey, ...args }) => {
  const entry = await keys().findOne({ _id: commandKey(grant, 'move_card', idempotencyKey) });
  return entry && ((user) => replay(entry, fingerprintOf(args), user, 'card'));
};

const withCommandKey = async (grant, tool, type, idempotencyKey, inputs, execute, receipt) => {
  const key = commandKey(grant, tool, idempotencyKey);
  const fingerprint = fingerprintOf(inputs);
  const commands = keys();
  try {
    await commands.insertOne({
      _id: key,
      fingerprint,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const entry = await commands.findOne({ _id: key });
    if (receipt && entry?.recordId && entry.fingerprint === fingerprint) {
      await receipt.authorize(entry.result);
      return { ...entry.result, replayed: true };
    }
    return replay(entry, fingerprint, grant.user, type);
  }

  // Never run the command again for this key, even if a network or server
  // failure leaves the outcome unclear after a side effect.
  let result;
  try {
    result = await execute(key);
  } catch (error) {
    const message = error.commandRejected ? error.toolMessage : receipt?.rejection?.(error);
    if (message) {
      await commands.updateOne({ _id: key, fingerprint }, { $set: { rejection: message } });
    }
    throw error;
  }
  await commands.updateOne(
    { _id: key, fingerprint },
    { $set: { recordId: result.id, ...(receipt && { result }) } },
  );
  return result;
};

// Only accept a server-side command ID from a verified, grant-bound receipt.
const recordedId = async (commandId) => {
  const entry = await keys().findOne({ _id: commandId });
  if (!entry?.recordId) {
    throw fail('This request is pending or its outcome is unknown. Check Planner before retrying.');
  }
  return entry.recordId;
};

const writeTool = ({ name, description, schema, action, type, destructive = true, prepare }) => ({
  name,
  scope: WRITE_SCOPE,
  description,
  schema,
  destructive,
  async run(grant, { idempotencyKey, ...args }, expectedBoardId) {
    const execute = async () => {
      const inputs = prepare ? await prepare(grant.user, args) : args;
      const { item } = await runAction(action(), grant.user, inputs, name, expectedBoardId);
      return { id: item.id };
    };
    return idempotencyKey
      ? withCommandKey(grant, name, type, idempotencyKey, args, execute)
      : execute();
  },
});

module.exports = {
  writeTool,
  withCommandKey,
  findMoveReceipt,
  recordedId,
  initializeCommandKeys,
  fail,
};
