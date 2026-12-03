const { createHash, randomBytes } = require('node:crypto');

const hash = (value) => createHash('sha256').update(value).digest('hex');
const randomToken = () => randomBytes(32).toString('base64url');

const createOAuthStore = (db) => {
  const entries = db.collection('mcp_oauth_entries');
  const grants = db.collection('mcp_oauth_grants');
  const clients = db.collection('mcp_oauth_clients');
  const key = (kind, token) => `${kind}:${hash(token)}`;
  const live = (kind, token) => ({
    _id: key(kind, token),
    expiresAt: { $gt: new Date() },
  });

  return {
    entries,
    grants,
    clients,

    async initialize() {
      await entries.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await grants.createIndex({ userId: 1, revokedAt: 1 });
    },

    async issue(kind, data, lifetime) {
      const token = randomToken();
      await entries.insertOne({
        _id: key(kind, token),
        ...data,
        expiresAt: new Date(Date.now() + lifetime * 1000),
      });
      return token;
    },

    read(kind, token) {
      return entries.findOne(live(kind, token));
    },

    take(kind, token, match = {}) {
      return entries.findOneAndDelete({ ...live(kind, token), ...match });
    },
  };
};

module.exports = { createOAuthStore, hash, randomToken };
