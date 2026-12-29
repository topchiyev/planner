/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import { call, put, race, select, take } from 'redux-saga/effects';

import { isAccessChange } from './access-snapshot';
import ActionTypes from '../../../constants/ActionTypes';
import EntryActionTypes from '../../../constants/EntryActionTypes';

import request from '../request';
import requests from '../requests';
import selectors from '../../../selectors';
import actions from '../../../actions';
import api from '../../../api';
import i18n from '../../../i18n';
import { removeAccessToken } from '../../../utils/access-token-storage';
import { forgetBoardViews } from '../../../utils/board-view-memory';
import { forgetListScrolls } from '../../../utils/list-scroll-memory';
import { removeLoginRedirect, setLoginRedirect } from '../../../utils/login-redirect-storage';

function* loadInitialSnapshot() {
  const { item: bootstrap } = yield call(request, api.getBootstrap);
  yield put(actions.initializeCore.fetchBootstrap(bootstrap));
  const snapshot = yield call(requests.fetchCore);
  yield call(i18n.changeLanguage, snapshot.user.language);
  yield call(i18n.loadCoreLocale);
  return snapshot;
}

export function* initializeCore() {
  let snapshot;
  while (!snapshot) {
    const result = yield race({
      snapshot: call(loadInitialSnapshot),
      changed: take(isAccessChange),
      disconnected: take(ActionTypes.SOCKET_DISCONNECT_HANDLE),
      reconnected: take(EntryActionTypes.SOCKET_RECONNECT_HANDLE),
      loggedOut: take(ActionTypes.LOGOUT),
    });
    if (result.loggedOut) return;
    if (result.disconnected) {
      const next = yield take([EntryActionTypes.SOCKET_RECONNECT_HANDLE, ActionTypes.LOGOUT]);
      if (next.type === ActionTypes.LOGOUT) return;
    }
    snapshot = result.snapshot;
  }

  const {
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
  } = snapshot;

  yield put(
    actions.initializeCore(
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
}

export function* changeCoreLanguage(language) {
  yield call(i18n.loadCoreLocale, language);
  yield call(i18n.changeLanguage, language);
}

export function* toggleFavorites(isEnabled) {
  yield put(actions.toggleFavorites(isEnabled));

  const currentUserId = yield select(selectors.selectCurrentUserId);

  try {
    yield call(request, api.updateUser, currentUserId, {
      enableFavoritesByDefault: isEnabled,
    });
  } catch {
    /* empty */
  }
}

export function* toggleEditMode(isEnabled) {
  yield put(actions.toggleEditMode(isEnabled));
}

export function* focusBoardFilter() {
  yield put(actions.focusBoardFilter());
}

export function* updateHomeView(value) {
  yield put(actions.updateHomeView(value));

  const currentUserId = yield select(selectors.selectCurrentUserId);

  try {
    yield call(request, api.updateUser, currentUserId, {
      defaultHomeView: value,
    });
  } catch {
    /* empty */
  }
}

export function* logout(revokeAccessToken) {
  // A session that ended without being asked to — a token that expired or was
  // revoked underneath the user — should drop them back where they were once
  // they sign in again. An explicit sign-out must not, and clears anything
  // remembered before it.
  if (revokeAccessToken) {
    yield call(removeLoginRedirect);
  } else {
    const location = yield select(selectors.selectLocationPath);

    yield call(setLoginRedirect, location);
  }

  yield call(removeAccessToken);
  // Everything this window was holding about the boards it had open. None of it
  // belongs to the next person to sign in here.
  yield call(forgetBoardViews);
  yield call(forgetListScrolls);

  if (revokeAccessToken) {
    yield put(actions.logout.revokeAccessToken());

    try {
      yield call(request, api.deleteCurrentAccessToken);
    } catch {
      /* empty */
    }
  }

  yield put(actions.logout()); // TODO: next url
}

export default {
  initializeCore,
  changeCoreLanguage,
  toggleFavorites,
  toggleEditMode,
  focusBoardFilter,
  updateHomeView,
  logout,
};
