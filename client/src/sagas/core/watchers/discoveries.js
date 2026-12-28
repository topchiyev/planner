import { call, put, select, takeEvery, takeLatest } from 'redux-saga/effects';

import request from '../request';
import { listDiscoveries } from '../../../api/discoveries';
import ActionTypes from '../../../constants/ActionTypes';
import selectors from '../../../selectors';

export function* refreshDiscoveries({ type }) {
  if (
    type === ActionTypes.LOGOUT ||
    type === ActionTypes.SOCKET_DISCONNECT_HANDLE ||
    (yield select(selectors.selectIsSocketDisconnected))
  ) {
    return;
  }
  try {
    const { items } = yield call(request, listDiscoveries, {});
    yield put({ type: ActionTypes.DISCOVERIES_LOADED, payload: { items } });
  } catch {
    yield put({ type: ActionTypes.DISCOVERIES_FAILED });
  }
}

export default function* discoveryWatchers() {
  // Project visibility and account role changes need not write a Discovery.
  yield takeEvery(
    [
      ActionTypes.PROJECT_MANAGER_CREATE_HANDLE,
      ActionTypes.PROJECT_MANAGER_CREATE__SUCCESS,
      ActionTypes.PROJECT_MANAGER_DELETE_HANDLE,
      ActionTypes.PROJECT_MANAGER_DELETE__SUCCESS,
      ActionTypes.PROJECT_UPDATE_HANDLE,
      ActionTypes.PROJECT_UPDATE__SUCCESS,
      ActionTypes.USER_UPDATE_HANDLE,
      ActionTypes.USER_UPDATE__SUCCESS,
    ],
    function* invalidate({ payload }) {
      const actor = payload.user || payload.projectManager;
      if (!actor || (actor.userId || actor.id) === (yield select(selectors.selectCurrentUserId))) {
        yield put({ type: ActionTypes.DISCOVERIES_REFRESH });
      }
    },
  );

  yield takeLatest(
    [
      ActionTypes.CORE_INITIALIZE,
      ActionTypes.DISCOVERIES_REFRESH,
      ActionTypes.SOCKET_DISCONNECT_HANDLE,
      ActionTypes.SOCKET_RECONNECT_HANDLE,
      ActionTypes.LOGOUT,
    ],
    refreshDiscoveries,
  );
}
