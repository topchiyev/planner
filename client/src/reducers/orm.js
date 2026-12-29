/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import { createReducer } from 'redux-orm';

import orm from '../orm';
import ActionTypes from '../constants/ActionTypes';

export const evictUnreadableBoards = (state, projectId) => {
  const session = orm.session(state.orm);
  const user = session.User.withId(state.auth.userId);
  const boards = projectId ? session.Board.filter({ projectId }) : session.Board.all();
  boards.toModelArray().forEach((board) => {
    if (!board.isAvailableForUser(user)) board.deleteWithRelated(true);
  });
  return session.state === state.orm ? state : { ...state, orm: session.state };
};

const reduce = createReducer(orm);

export default (state, action) => {
  // Initial data is an authoritative snapshot, not an upsert into transient
  // socket state received while the account and its roster were loading.
  if (action.type === ActionTypes.CORE_INITIALIZE) return reduce(undefined, action);

  // Both fetches start from an existing summary. A revocation while the
  // request was pending must not reinsert the old board and its roster.
  if (
    state &&
    (action.type === ActionTypes.LOCATION_CHANGE_HANDLE ||
      action.type === ActionTypes.BOARD_FETCH__SUCCESS) &&
    action.payload.board &&
    !orm.session(state).Board.idExists(action.payload.board.id)
  ) {
    return state;
  }
  return reduce(state, action);
};
