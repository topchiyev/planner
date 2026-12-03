/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { transaction } = require('../../../../db/mongo');
const { deactivateExcessUsers } = require('../../../../db/user-limits');

/* Query methods */

const getOneMain = () => InternalConfig.findOne(InternalConfig.MAIN_ID);

const updateOneMain = (values) =>
  transaction(async () => {
    const prev = await getOneMain();
    const internalConfig = await InternalConfig.updateOne(InternalConfig.MAIN_ID).set({
      ...values,
    });

    let deactivatedUserIds;
    if (
      Number.isInteger(internalConfig.activeUsersLimit) &&
      (prev.activeUsersLimit === null || internalConfig.activeUsersLimit < prev.activeUsersLimit)
    ) {
      deactivatedUserIds = await deactivateExcessUsers(
        internalConfig.activeUsersLimit,
        sails.config.custom.defaultAdminEmail,
      );
    }
    return { internalConfig, deactivatedUserIds, prev };
  });

module.exports = {
  getOneMain,
  updateOneMain,
};
