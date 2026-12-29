/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import { combineReducers } from 'redux';

import discoveries from './discoveries';
import projectTabChanges from './project-tab-changes';
import router from './router';
import socket from './socket';
import orm, { evictUnreadableBoards } from './orm';
import ActionTypes from '../constants/ActionTypes';
import common from './common';
import auth from './auth';
import core from './core';
import ui from './ui';

const reduce = combineReducers({
  discoveries,
  projectTabChanges,
  router,
  socket,
  orm,
  common,
  auth,
  core,
  ui,
});

// Check the final roster and role against the authenticated identity, not the
// pre-update IDs collected by the socket handler or another user's grants.
export default (state, action) => {
  const next = reduce(state, action);
  const { userId } = next.auth;
  if (!userId) return next;

  switch (action.type) {
    case ActionTypes.PROJECT_MANAGER_DELETE_HANDLE:
    case ActionTypes.PROJECT_MANAGER_DELETE__SUCCESS:
      if (action.payload.projectManager.userId !== userId) return next;
      return evictUnreadableBoards(next, action.payload.projectManager.projectId);
    case ActionTypes.USER_UPDATE_HANDLE:
    case ActionTypes.USER_UPDATE__SUCCESS:
      if (action.payload.user.id !== userId) return next;
      return evictUnreadableBoards(next);
    default:
      return next;
  }
};
