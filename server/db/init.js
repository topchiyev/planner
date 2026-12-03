/* eslint-disable no-console */

const path = require('path');
const dotenv = require('dotenv');
const validator = require('validator');

const { connect, sessionOptions, transact } = require('./mongo');
const { assertStartupAllowed, ensureSchema } = require('./schema');
const { saveAdmin } = require('./admin');
const { deactivateExcessUsers } = require('./user-limits');

dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });

(async () => {
  const manager = await connect();
  const { db, client } = manager;
  try {
    await assertStartupAllowed(db);
    await ensureSchema(db);
    const email = process.env.DEFAULT_ADMIN_EMAIL?.toLowerCase();
    const username = process.env.DEFAULT_ADMIN_USERNAME?.toLowerCase();
    if (email) {
      if (!validator.isEmail(email) || email.length > 256) {
        console.warn('Invalid DEFAULT_ADMIN_EMAIL; skipping the default administrator.');
      } else {
        const name = process.env.DEFAULT_ADMIN_NAME?.slice(0, 128);
        const password = process.env.DEFAULT_ADMIN_PASSWORD;
        const isUsernameValid =
          username &&
          /^[a-z0-9]+([._][a-z0-9]+)*$/.test(username) &&
          username.length >= 3 &&
          username.length <= 32;
        const usernameInUse =
          isUsernameValid &&
          (await db.collection('user_account').findOne({ username, email: { $ne: email } }));
        if (username && (!isUsernameValid || usernameInUse)) {
          console.warn(
            'Invalid or occupied DEFAULT_ADMIN_USERNAME; leaving the username unchanged.',
          );
        }
        if ((name && password) || (await db.collection('user_account').findOne({ email }))) {
          await saveAdmin(db, {
            email,
            password,
            name,
            username: isUsernameValid && !usernameInUse ? username : undefined,
          });
        } else {
          console.warn(
            'Set DEFAULT_ADMIN_NAME and DEFAULT_ADMIN_PASSWORD to create the default administrator.',
          );
        }
      }
    }

    const values = {};
    if (process.env.STORAGE_LIMIT) values.storage_limit = process.env.STORAGE_LIMIT;
    const limit = Number.parseInt(process.env.ACTIVE_USERS_LIMIT, 10);
    if (Number.isSafeInteger(limit) && limit >= 0) values.active_users_limit = limit;
    await transact(manager, async () => {
      const options = { ...sessionOptions(), returnDocument: 'after' };
      const config = await db
        .collection('internal_config')
        .findOneAndUpdate(
          { _id: '1' },
          { $set: values, $inc: { user_limit_revision: 1 } },
          options,
        );
      if (Number.isInteger(config.active_users_limit)) {
        await deactivateExcessUsers(config.active_users_limit, email, db);
      }
    });
  } finally {
    await client.close();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
