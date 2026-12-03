/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

// Native MongoDB operations bypass Waterline's physical-to-logical mapping.
const makeRowToModelTransformer = (Model) => {
  // eslint-disable-next-line no-underscore-dangle
  const transformations = _.invert(Model._transformer._transformations);

  return (row) =>
    row &&
    Object.fromEntries(
      Object.entries(row)
        .filter(([key]) => Object.hasOwn(transformations, key))
        .map(([key, value]) => [transformations[key], value]),
    );
};

module.exports = { makeRowToModelTransformer };
