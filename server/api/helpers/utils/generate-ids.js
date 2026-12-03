/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { generateIds } = require('../../../db/mongo');

module.exports = {
  inputs: {
    total: {
      type: 'number',
      required: true,
    },
  },

  fn(inputs) {
    return generateIds(inputs.total);
  },
};
