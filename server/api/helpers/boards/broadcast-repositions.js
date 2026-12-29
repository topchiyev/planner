module.exports = {
  inputs: {
    scoper: { type: 'ref', required: true },
    repositions: { type: 'ref', required: true },
  },

  async fn({ scoper, repositions }) {
    if (!repositions.length) return;
    await scoper.getUserIdsWithFullProjectVisibility();
    const audience = scoper.clone();
    // eslint-disable-next-line no-restricted-syntax
    for (const { record, position } of repositions) {
      audience.replaceBoard(record);
      // eslint-disable-next-line no-await-in-loop
      const userIds = await audience.getBoardRelatedUserIds();
      userIds.forEach((userId) => {
        sails.sockets.broadcast(`user:${userId}`, 'boardUpdate', {
          item: { id: record.id, position },
        });
      });
    }
  },
};
