/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const { BSONRegExp } = require('mongodb');

const { collection, transaction } = require('../../../../db/mongo');
const { issue, lockPlacement } = require('../../../../utils/ticketing');
const buildSearchParts = require('../../../../utils/build-query-parts');
const { makeRowToModelTransformer } = require('../helpers');

const LIMIT = 50;

const transformRowToModel = makeRowToModelTransformer(Card);

const defaultFind = (criteria, { sort = 'id', limit } = {}) =>
  Card.find(criteria).sort(sort).limit(limit);

/* Query methods */

const createOne = (values) =>
  transaction(async () => {
    const identity = await issue(values);
    if (!identity || values.ticketCode !== undefined || values.ticketIndex !== undefined) {
      throw Object.assign(new Error('Invalid ticket choice or placement'), { code: 'E_TICKET' });
    }
    return Card.create({ ...values, ...identity }).fetch();
  });

const getByIds = (ids) => defaultFind(ids);

const getByBoardId = (boardId) =>
  defaultFind({
    boardId,
  });

const getByListId = async (listId, { exceptIdOrIds, sort = ['position', 'id'] } = {}) => {
  const criteria = {
    listId,
  };

  if (exceptIdOrIds) {
    criteria.id = {
      '!=': exceptIdOrIds,
    };
  }

  return defaultFind(criteria, { sort });
};

const getByEndlessListId = async (
  listId,
  { before, search, ticketKind, userIds, labelIds, excludedLabelIds },
) => {
  if (userIds?.length === 0 || labelIds?.length === 0) {
    return [];
  }

  const match = { list_id: listId };
  if (before) {
    const changedAt = new Date(before.listChangedAt);
    match.$or = [
      { list_changed_at: { $lt: changedAt } },
      { list_changed_at: changedAt, _id: { $lt: before.id } },
    ];
  }

  if (ticketKind === 'generic') match.ticket_code = null;
  else if (ticketKind) match.ticket_kind = ticketKind;

  if (search) {
    const parts = search.startsWith('/')
      ? [search.slice(1)]
      : buildSearchParts(search).map((part) => RegExp.escape(part));
    if (parts.length > 0) {
      // Match the board UI: each word can occur in a different field.
      match.$and = parts.map((part) => ({
        $or: ['name', 'description', 'ticket_code'].map((field) => ({
          [field]: new BSONRegExp(part, 'i'),
        })),
      }));
    }
  }

  const pipeline = [{ $match: match }, { $sort: { list_changed_at: -1, _id: -1 } }];

  if (userIds) {
    pipeline.push(
      {
        $lookup: {
          from: 'card_membership',
          localField: '_id',
          foreignField: 'card_id',
          pipeline: [{ $match: { user_id: { $in: userIds } } }, { $limit: 1 }],
          as: 'matching_members',
        },
      },
      {
        $lookup: {
          from: 'task_list',
          localField: '_id',
          foreignField: 'card_id',
          pipeline: [
            {
              $lookup: {
                from: 'task',
                localField: '_id',
                foreignField: 'task_list_id',
                pipeline: [{ $match: { assignee_user_id: { $in: userIds } } }, { $limit: 1 }],
                as: 'matching_tasks',
              },
            },
            { $match: { 'matching_tasks.0': { $exists: true } } },
            { $limit: 1 },
          ],
          as: 'matching_task_lists',
        },
      },
      {
        $match: {
          $or: [
            { 'matching_members.0': { $exists: true } },
            { 'matching_task_lists.0': { $exists: true } },
          ],
        },
      },
      { $unset: ['matching_members', 'matching_task_lists'] },
    );
  }

  if (labelIds || excludedLabelIds?.length) {
    const labelMatch = {};
    if (labelIds) labelMatch.$in = labelIds;
    if (excludedLabelIds?.length) labelMatch.$nin = excludedLabelIds;

    pipeline.push(
      {
        $lookup: {
          from: 'card_label',
          localField: '_id',
          foreignField: 'card_id',
          pipeline: [{ $project: { _id: 0, label_id: 1 } }],
          as: 'card_labels',
        },
      },
      {
        $match: { 'card_labels.label_id': labelMatch },
      },
      { $unset: 'card_labels' },
    );
  }

  pipeline.push({ $limit: LIMIT });

  try {
    const rows = await collection('card').aggregate(pipeline, { maxTimeMS: 3000 }).toArray();
    return rows.map(transformRowToModel);
  } catch (error) {
    if (
      error.code === 51091 ||
      (error.code === 2 && /regular expression|regex/i.test(error.message))
    ) {
      return [];
    }
    throw error;
  }
};

const getByListIds = async (listIds, { sort = ['position', 'id'] } = {}) =>
  defaultFind(
    {
      listId: listIds,
    },
    { sort },
  );

const getOneById = (id, { listId } = {}) => {
  const criteria = {
    id,
  };

  if (listId) {
    criteria.listId = listId;
  }

  return Card.findOne(criteria);
};

const update = async (criteria, values) => {
  if (!_.isUndefined(values.isClosed)) {
    return transaction(async () => {
      const cards = await Card.update(criteria).set(values).fetch();

      let tasks = [];
      if (!_.isUndefined(values.isClosed)) {
        tasks = await Task.update({
          linkedCardId: sails.helpers.utils.mapRecords(cards),
        })
          .set({
            isCompleted: values.isClosed,
          })
          .fetch();
      }

      return { cards, tasks };
    });
  }

  const cards = await Card.update(criteria).set(values).fetch();
  return { cards };
};

const updateOne = async (criteria, values, { positionUnderLock = false } = {}) => {
  if (values.listId || values.boardId || !_.isUndefined(values.isClosed)) {
    return transaction(async () => {
      if (values.listId || values.boardId) {
        const source = await Card.findOne(criteria);
        if (!source || (source.ticketCode && values.boardId && values.boardId !== source.boardId)) {
          return { card: null };
        }
        if (
          !(await lockPlacement(values.boardId || source.boardId, values.listId || source.listId))
        ) {
          return { card: null };
        }
      }
      // Read neighbors only after locking the destination. On a transaction
      // retry compute from the original requested position and a fresh snapshot.
      const changes = { ...values };
      let repositions = [];
      if (positionUnderLock && !_.isNil(values.position)) {
        const neighbors = await getByListId(values.listId, { exceptIdOrIds: criteria.id });
        const placement = sails.helpers.utils.insertToPositionables(values.position, neighbors);
        changes.position = placement.position;
        repositions = placement.repositions;
      }
      const card = await Card.updateOne(criteria).set(changes);
      if (card) {
        // Guarded moves must not reposition neighbors on a failed placement.
        // eslint-disable-next-line no-restricted-syntax
        for (const { record, position } of repositions) {
          // eslint-disable-next-line no-await-in-loop
          await Card.updateOne({ id: record.id, listId: record.listId }).set({ position });
        }
      }

      let tasks;
      if (!_.isUndefined(values.isClosed) && card) {
        tasks = await Task.update({
          linkedCardId: card.id,
        })
          .set({
            isCompleted: card.isClosed,
          })
          .fetch();
      }

      return { card, tasks, repositions };
    });
  }

  const card = await Card.updateOne(criteria).set({ ...values });
  return { card };
};

// eslint-disable-next-line no-underscore-dangle
const delete_ = (criteria) => Card.destroy(criteria).fetch();

const deleteOne = (criteria) => Card.destroyOne(criteria);

module.exports = {
  createOne,
  getByIds,
  getByBoardId,
  getByListId,
  getByEndlessListId,
  getByListIds,
  getOneById,
  update,
  updateOne,
  deleteOne,
  delete: delete_,
};
