const { Long } = require('mongodb');

const { connect, reserveIds, sessionOptions, transact } = require('./mongo');
const { assertStartupAllowed, ensureSchema, getUniqueFields } = require('./schema');

const datastores = {};
const operators = {
  '<': '$lt',
  '<=': '$lte',
  '>': '$gt',
  '>=': '$gte',
  '!=': '$ne',
  in: '$in',
  nin: '$nin',
};

const isDateField = (field) => field.endsWith('_at') || field === 'due_date';
const isByteCount = (table, field) =>
  (table === 'uploaded_file' && field === 'size') ||
  (table === 'storage_usage' &&
    ['total', 'attachments', 'user_avatars', 'background_images'].includes(field));

const serialize = (table, field, value) => {
  if (value == null) return value;
  if (isDateField(field)) return new Date(value);
  if (isByteCount(table, field)) return Long.fromString(String(value));
  return value;
};

const deserialize = (table, record) =>
  Object.fromEntries(
    Object.entries(record).map(([field, value]) => [
      field,
      value != null && isByteCount(table, field) ? String(value) : value,
    ]),
  );

const toFilter = (table, where) =>
  Object.fromEntries(
    Object.entries(where).map(([field, value]) => {
      if (field === 'and' || field === 'or') {
        return [`$${field}`, value.map((part) => toFilter(table, part))];
      }

      const convert = (item) => serialize(table, field, item);
      if (value && Object.getPrototypeOf(value) === Object.prototype) {
        const constraints = Object.entries(value).map(([operator, operand]) => {
          if (operator === 'like') {
            // Waterline translates contains to LIKE, escaping literal percent signs.
            const tokens = operand.match(/\\%|%|[^%\\]+|\\/g) || [];
            const pattern = tokens
              .map((token) => (token === '%' ? '.*' : RegExp.escape(token === '\\%' ? '%' : token)))
              .join('');
            return ['$regex', new RegExp(`^${pattern}$`, 'i')];
          }
          if (!Object.hasOwn(operators, operator)) {
            throw new Error(`Unsupported Planner datastore operator: ${operator}`);
          }
          return [
            operators[operator],
            Array.isArray(operand) ? operand.map(convert) : convert(operand),
          ];
        });
        return [field, Object.fromEntries(constraints)];
      }
      return [field, { $eq: convert(value) }];
    }),
  );

const cursor = (collection, filter, criteria, projection) => {
  const result = collection.find(filter, { ...sessionOptions(), projection });
  if (criteria.sort.length) {
    result.sort(
      criteria.sort.map((entry) => {
        const [[field, direction]] = Object.entries(entry);
        return [field, direction === 'DESC' ? -1 : 1];
      }),
    );
  }
  if (criteria.skip) result.skip(criteria.skip);
  if (criteria.limit < Number.MAX_SAFE_INTEGER) result.limit(criteria.limit);
  return result;
};

const method = (execute) => (name, query, callback) => {
  const { manager, definitions } = datastores[name];
  const table = query.using;
  const collection = manager.db.collection(table);
  Promise.resolve()
    .then(() => execute({ ...query, table, collection, manager, definition: definitions[table] }))
    .then(
      (result) => callback(null, result),
      (error) => {
        if (error.code === 11000) {
          // Waterline translates this standard adapter error into E_UNIQUE.
          const indexName = error.message.match(/ index: (\S+) dup key:/)?.[1];
          const keys = error.keyPattern
            ? Object.keys(error.keyPattern)
            : getUniqueFields(table, indexName);
          Object.assign(error, { footprint: { identity: 'notUnique', keys } });
        }
        callback(error);
      },
    );
};

const physicalColumns = ({ definition }) =>
  Object.values(definition)
    .filter(({ columnName, collection }) => columnName && !collection)
    .map(({ columnName }) => columnName);

const projectFields = (fields) => Object.fromEntries(fields.map((field) => [field, 1]));

const insert = async ({ table, collection, manager, definition, records, meta }) => {
  const ids = await reserveIds(manager.db, records.filter((record) => !record._id).length);
  let allocated = 0;
  const now = new Date();
  const documents = records.map((record) => {
    const data = Object.fromEntries(physicalColumns(definition).map((field) => [field, null]));
    Object.entries(record).forEach(([field, value]) => {
      data[field] = serialize(table, field, value);
    });
    if (!data._id) {
      data._id = ids[allocated];
      allocated += 1;
    }
    if (!data.created_at) data.created_at = now;
    return data;
  });
  if (documents.length === 1) {
    await collection.insertOne(documents[0], sessionOptions());
  } else if (documents.length > 1) {
    await transact(manager, () => collection.insertMany(documents, sessionOptions()));
  }
  return meta?.fetch ? documents.map((document) => deserialize(table, document)) : undefined;
};

// A fetched mutation must match, update/delete, and return the same set of
// documents. Use the existing session or start a transaction for that set.
const mutate = (operation) =>
  method(async ({ table, collection, manager, definition, criteria, valuesToSet, meta }) => {
    const filter = toFilter(table, criteria.where);
    const update =
      operation === 'update'
        ? {
            $set: Object.fromEntries(
              Object.entries(valuesToSet).map(([field, value]) => [
                field,
                serialize(table, field, value),
              ]),
            ),
          }
        : undefined;
    const write = (target) =>
      operation === 'update'
        ? collection.updateMany(target, update, sessionOptions())
        : collection.deleteMany(target, sessionOptions());

    return transact(manager, async () => {
      if (!meta?.fetch) {
        await write(filter);
        return undefined;
      }

      const projection = projectFields(physicalColumns(definition));
      const records = await cursor(collection, filter, criteria, projection).toArray();
      if (!records.length) return [];

      const target = { _id: { $in: records.map((record) => record._id) } };
      await write(target);
      const result =
        operation === 'update' ? records.map((record) => ({ ...record, ...update.$set })) : records;
      return result.map((record) => deserialize(table, record));
    });
  });

module.exports = {
  identity: 'planner-mongodb',
  adapterApiVersion: 1,
  datastores,

  registerDatastore(config, models, callback) {
    connect()
      .then(async (manager) => {
        try {
          await assertStartupAllowed(manager.db);
          await ensureSchema(manager.db);
          const definitions = Object.fromEntries(
            Object.values(models).map((model) => [model.tableName, model]),
          );
          datastores[config.identity] = { config, driver: {}, manager, definitions };
        } catch (error) {
          await manager.client.close();
          throw error;
        }
      })
      .then(() => callback(), callback);
  },

  teardown(name, callback) {
    const entry = datastores[name];
    delete datastores[name];
    if (!entry) {
      callback();
      return;
    }
    entry.manager.client.close().then(() => callback(), callback);
  },

  find: method(async ({ table, collection, criteria }) => {
    const projection = projectFields(criteria.select);
    if (!Object.hasOwn(projection, '_id')) projection._id = 0;
    const records = await cursor(
      collection,
      toFilter(table, criteria.where),
      criteria,
      projection,
    ).toArray();
    return records.map((record) => deserialize(table, record));
  }),

  count: method(({ table, collection, criteria }) =>
    collection.countDocuments(toFilter(table, criteria.where), sessionOptions()),
  ),

  create: method(async (query) => {
    const records = await insert({ ...query, records: [query.newRecord] });
    return records && records[0];
  }),

  createEach: method((query) => insert({ ...query, records: query.newRecords })),
  update: mutate('update'),
  destroy: mutate('destroy'),
};
