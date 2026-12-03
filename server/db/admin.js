const bcrypt = require('bcrypt');

const { attributes } = require('../api/models/User');
const { reserveIds, sessionOptions } = require('./mongo');

const defaults = Object.fromEntries(
  Object.entries(attributes)
    .filter(([, attribute]) => attribute.type && !attribute.model && !attribute.collection)
    .map(([name, attribute]) => [attribute.columnName || name, attribute.defaultsTo ?? null]),
);

const saveAdmin = async (db, { email, password, name, username }, expectedUser) => {
  const users = db.collection('user_account');
  const existing = await users.findOne({ email }, sessionOptions());
  if (expectedUser !== undefined && expectedUser !== (existing?._id ?? null)) {
    throw new Error('The account changed during setup. Run the command again.');
  }

  if (!existing && (!password || !name)) {
    throw new Error('A new administrator requires both a password and a name.');
  }

  const values = { email, role: 'admin', is_deactivated: false };
  if (name) values.name = name;
  if (username) values.username = username;

  if (password && (!existing?.password || !(await bcrypt.compare(password, existing.password)))) {
    values.password = await bcrypt.hash(password, 10);
    if (existing) values.password_changed_at = new Date();
  }

  if (existing) {
    await users.updateOne(
      { _id: existing._id },
      {
        $set: { ...values, updated_at: new Date() },
      },
      sessionOptions(),
    );
  } else {
    const [id] = await reserveIds(db, 1);
    await users.insertOne(
      { ...defaults, ...values, _id: id, created_at: new Date(), updated_at: null },
      sessionOptions(),
    );
  }
};

module.exports = { saveAdmin };
