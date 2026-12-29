/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import { call, put, race, select, take } from 'redux-saga/effects';

import request from '../request';
import requests from '../requests';
import selectors from '../../../selectors';
import actions from '../../../actions';
import api from '../../../api';
import { isAccessChange, snapshotInterrupted } from './access-snapshot';

function* fetchSnapshot() {
  const { item: bootstrap } = yield call(request, api.getBootstrap);
  const core = yield call(requests.fetchCore);
  return { bootstrap, ...core };
}

// The project roster, active board and inbox come from separate requests.
// Never publish a snapshot spanning a live change to our access.
function* fetchCurrentSnapshot(userId) {
  while (true) {
    const { snapshot, interrupted } = yield race({
      snapshot: call(fetchSnapshot),
      interrupted: take(snapshotInterrupted),
      changed: take((action) => isAccessChange(action, userId)),
    });
    if (interrupted) return null;
    if (snapshot) return snapshot;
  }
}

export function* handleSocketDisconnect() {
  yield put(actions.handleSocketDisconnect());
}

export function* handleSocketReconnect() {
  const currentUserId = yield select(selectors.selectCurrentUserId);
  // Initialization owns retries until the first authenticated snapshot lands.
  if (!currentUserId) return;
  const { boardId } = yield select(selectors.selectPath);

  yield put(actions.handleSocketReconnect.fetchCore(currentUserId, boardId));

  let bootstrap;
  let config;
  let user;
  let board;
  let webhooks;
  let users;
  let projects;
  let projectManagers;
  let backgroundImages;
  let baseCustomFieldGroups;
  let boards;
  let boardMemberships;
  let labels;
  let lists;
  let cards;
  let cardMemberships;
  let cardLabels;
  let taskLists;
  let tasks;
  let attachments;
  let customFieldGroups;
  let customFields;
  let customFieldValues;
  let notifications;

  try {
    const snapshot = yield call(fetchCurrentSnapshot, currentUserId);
    if (!snapshot) return;

    ({
      bootstrap,
      config,
      user,
      board,
      webhooks,
      users,
      projects,
      projectManagers,
      backgroundImages,
      baseCustomFieldGroups,
      boards,
      boardMemberships,
      labels,
      lists,
      cards,
      cardMemberships,
      cardLabels,
      taskLists,
      tasks,
      attachments,
      customFieldGroups,
      customFields,
      customFieldValues,
      notifications,
    } = snapshot);
  } catch {
    return;
  }

  yield put(
    actions.handleSocketReconnect(
      bootstrap,
      config,
      user,
      board,
      webhooks,
      users,
      projects,
      projectManagers,
      backgroundImages,
      baseCustomFieldGroups,
      boards,
      boardMemberships,
      labels,
      lists,
      cards,
      cardMemberships,
      cardLabels,
      taskLists,
      tasks,
      attachments,
      customFieldGroups,
      customFields,
      customFieldValues,
      notifications,
    ),
  );

  const isAvailableForCurrentUser = yield select(selectors.isCurrentModalAvailableForCurrentUser);

  if (!isAvailableForCurrentUser) {
    yield put(actions.closeModal());
  }
}

export default {
  handleSocketDisconnect,
  handleSocketReconnect,
};
