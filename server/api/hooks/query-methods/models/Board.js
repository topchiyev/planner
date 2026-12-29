/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { transaction } = require('../../../../db/mongo');

const tabs = require('../../../../project-tabs');
const creation = require('../../../../project-creation');

const defaultFind = (criteria, { sort = 'id' } = {}) => Board.find(criteria).sort(sort);

/* Query methods */

// Read neighbors on every transaction attempt. place() writes the same project
// document as project deletion, manager changes and other tab mutations.
const reservePosition = async (projectId, requested, exceptIdOrIds) => {
  const boards = await Board.qm.getByProjectId(projectId, { exceptIdOrIds });
  // Omitted position means append at commit time, never at the position
  // observed by a potentially stale browser when it opened the form.
  const target = requested ?? (boards.at(-1)?.position ?? 0) + 65536;
  const placement = sails.helpers.utils.insertToPositionables(target, boards);
  // These adjustments preserve relative order; only the inserted/moved board
  // needs a new mixed rank. Publish the adjustments only after commit.
  // eslint-disable-next-line no-restricted-syntax
  for (const { record, position } of placement.repositions) {
    // eslint-disable-next-line no-await-in-loop
    await Board.updateOne({ id: record.id, projectId }).set({ position });
  }
  return placement;
};

const createOne = (values, { user, requireManager = false, creationKey } = {}) =>
  transaction(async () => {
    const { projectId, name } = values;
    const managerId = requireManager ? user.id : undefined;
    const receipt =
      requireManager &&
      (await creation.begin({
        projectId,
        userId: managerId,
        kind: 'board',
        key: creationKey,
        payload: { name, position: values.position },
      }));
    if (receipt?.id) {
      const board = await Board.findOne({ id: receipt.id, projectId });
      await tabs.requireManager(projectId, managerId);
      if (!board) {
        throw Object.assign(new Error('Board unavailable'), { status: 404 });
      }
      const boardMembership = await BoardMembership.qm.getOneByBoardIdAndUserId(board.id, user.id);
      return { board, boardMembership, replayed: true };
    }

    const { position, repositions } = await reservePosition(projectId, values.position);
    const board = await Board.create({ ...values, position }).fetch();
    await tabs.place(
      projectId,
      { type: 'board', id: board.id },
      { position: values.position, userId: managerId },
    );

    const boardMembership = await BoardMembership.create({
      projectId: board.projectId,
      boardId: board.id,
      userId: user.id,
      role: BoardMembership.Roles.EDITOR,
    }).fetch();

    const lists = await List.createEach(
      [List.Types.ARCHIVE, List.Types.TRASH].map((type) => ({
        type,
        boardId: board.id,
      })),
    ).fetch();

    if (receipt) await receipt.finish(board.id);
    return { board, boardMembership, lists, repositions };
  });

const getByIds = (ids, { exceptProjectIdOrIds } = {}) => {
  const criteria = {
    id: ids,
  };

  if (exceptProjectIdOrIds) {
    criteria.projectId = {
      '!=': exceptProjectIdOrIds,
    };
  }

  return defaultFind(criteria);
};

const getByProjectId = (projectId, { exceptIdOrIds, sort = ['position', 'id'] } = {}) => {
  const criteria = {
    projectId,
  };

  if (exceptIdOrIds) {
    criteria.id = {
      '!=': exceptIdOrIds,
    };
  }

  return defaultFind(criteria, { sort });
};

const getByProjectIds = (projectIds, { sort = ['position', 'id'] } = {}) =>
  defaultFind(
    {
      projectId: projectIds,
    },
    { sort },
  );

const getOneById = (id) => Board.findOne(id);

const updateWithPosition = (criteria, values, userId) =>
  transaction(async () => {
    const existing = await Board.findOne(criteria);
    if (!existing) return {};
    const { id, projectId } = existing;
    const { position, repositions } = await reservePosition(projectId, values.position, id);
    const board = await Board.updateOne({ id, projectId }).set({ ...values, position });
    await tabs.place(projectId, { type: 'board', id }, { position: values.position, userId });
    return { board, repositions };
  });

const updateOne = async (criteria, values) => {
  if (values.position !== undefined) return (await updateWithPosition(criteria, values)).board;
  return Board.updateOne(criteria).set({ ...values });
};

// Project cleanup only: the parent project has already been deleted.
// eslint-disable-next-line no-underscore-dangle
const delete_ = (criteria) => Board.destroy(criteria).fetch();

const deleteOne = (criteria, { userId } = {}) =>
  transaction(async () => {
    const board = await Board.destroyOne(criteria);
    if (board) {
      await tabs.touch(board.projectId);
      if (userId) await tabs.requireManager(board.projectId, userId);
    }
    return board;
  });

module.exports = {
  createOne,
  getByIds,
  getByProjectId,
  getByProjectIds,
  getOneById,
  updateOne,
  updateWithPosition,
  deleteOne,
  delete: delete_,
};
