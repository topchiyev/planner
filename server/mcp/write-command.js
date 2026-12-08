const Machine = require('machine');

const { collection } = require('../db/mongo');
const { hash } = require('./oauth-store');
const { WRITE_SCOPE } = require('./oauth-provider');
const { get } = require('./workspace-tools');

const fail = (toolMessage, status) =>
  Object.assign(new Error(toolMessage), { toolMessage, status });
const machines = new WeakMap();

const runAction = async (action, user, inputs, tool) => {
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
    return await machine(inputs).meta({ req: { currentUser: user } });
  } catch (error) {
    const responseType =
      error.code &&
      Object.hasOwn(action.exits, error.code) &&
      action.exits[error.code].responseType;
    if (responseType === 'notFound') throw fail('Record not found.');
    if (responseType === 'forbidden') throw fail('Not enough rights.');
    if (error.code === 'E_INVALID_ARGINS' || responseType === 'unprocessableEntity') {
      throw fail('Invalid command inputs or placement.');
    }
    throw error;
  }
};

const keys = () => collection('mcp_command_keys');
const initializeCommandKeys = () => keys().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const withCommandKey = async (grant, tool, type, idempotencyKey, inputs, execute) => {
  const key = hash(JSON.stringify([grant.id, tool, idempotencyKey]));
  const fingerprint = hash(
    JSON.stringify(Object.entries(inputs).sort(([a], [b]) => a.localeCompare(b))),
  );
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
    if (entry?.fingerprint !== fingerprint) throw fail('Retry key is already in use.');
    if (!entry.recordId) {
      throw fail(
        'This request is pending or its outcome is unknown. Check Planner before retrying.',
      );
    }
    await get(grant.user, type, entry.recordId);
    return { id: entry.recordId, replayed: true };
  }

  // Never run the command again for this key, even if a network or server
  // failure leaves the outcome unclear after a side effect.
  const result = await execute();
  await commands.updateOne({ _id: key }, { $set: { recordId: result.id } });
  return result;
};

const writeTool = ({ name, description, schema, action, type, destructive = true, prepare }) => ({
  name,
  scope: WRITE_SCOPE,
  description,
  schema,
  destructive,
  async run(grant, { idempotencyKey, ...args }) {
    const inputs = prepare ? await prepare(grant.user, args) : args;
    const execute = async () => {
      const { item } = await runAction(action(), grant.user, inputs, name);
      return { id: item.id };
    };
    return idempotencyKey
      ? withCommandKey(grant, name, type, idempotencyKey, args, execute)
      : execute();
  },
});

module.exports = { writeTool, withCommandKey, initializeCommandKeys, fail };
