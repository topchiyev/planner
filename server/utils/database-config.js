/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const fs = require('fs');

module.exports.getMongoUri = () => {
  const { MONGODB_URI, MONGODB_URI__FILE } = process.env;
  let uri = MONGODB_URI;
  if (!uri && MONGODB_URI__FILE) {
    [uri] = fs.readFileSync(MONGODB_URI__FILE, 'utf8').split(/\r?\n/, 1);
  }

  if (!uri || !/^mongodb(?:\+srv)?:\/\/[^/]+\/[^/?]+(?:\?|$)/.test(uri)) {
    throw new Error(
      'Set MONGODB_URI to a MongoDB connection string with an explicit database name.',
    );
  }

  return uri;
};
