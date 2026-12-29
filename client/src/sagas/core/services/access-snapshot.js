import { call, race, take } from 'redux-saga/effects';

import ActionTypes from '../../../constants/ActionTypes';
import EntryActionTypes from '../../../constants/EntryActionTypes';

// Before CORE_INITIALIZE there is no authenticated ORM user to apply a socket
// delta to. Invalidate the in-flight roster instead, even during locale loading.
export const INITIAL_ACCESS_CHANGED = 'INITIAL_ACCESS_CHANGED';

export const isAccessChange = ({ type, payload }, userId) => {
  // Once initialized, the entry watchers dispatch the corresponding Redux
  // changes. Do not retry a second time for the same socket notification.
  if (userId && type.startsWith(EntryActionTypes.PREFIX)) return false;
  switch (type) {
    case EntryActionTypes.PROJECT_CREATE_HANDLE:
    case EntryActionTypes.BOARD_CREATE_HANDLE:
    case INITIAL_ACCESS_CHANGED:
    case EntryActionTypes.BOARD_DELETE_HANDLE:
    case EntryActionTypes.PROJECT_DELETE_HANDLE:
    case ActionTypes.BOARD_DELETE_HANDLE:
    case ActionTypes.BOARD_DELETE__SUCCESS:
    case ActionTypes.PROJECT_DELETE_HANDLE:
    case ActionTypes.PROJECT_DELETE__SUCCESS:
      return true;
    case EntryActionTypes.PROJECT_MANAGER_CREATE_HANDLE:
    case EntryActionTypes.PROJECT_MANAGER_DELETE_HANDLE:
    case ActionTypes.PROJECT_MANAGER_CREATE_HANDLE:
    case ActionTypes.PROJECT_MANAGER_CREATE__SUCCESS:
    case ActionTypes.PROJECT_MANAGER_DELETE_HANDLE:
    case ActionTypes.PROJECT_MANAGER_DELETE__SUCCESS:
      return !userId || payload.projectManager.userId === userId;
    case EntryActionTypes.BOARD_MEMBERSHIP_CREATE_HANDLE:
    case EntryActionTypes.BOARD_MEMBERSHIP_UPDATE_HANDLE:
    case EntryActionTypes.BOARD_MEMBERSHIP_DELETE_HANDLE:
    case ActionTypes.BOARD_MEMBERSHIP_CREATE_HANDLE:
    case ActionTypes.BOARD_MEMBERSHIP_CREATE__SUCCESS:
    case ActionTypes.BOARD_MEMBERSHIP_UPDATE_HANDLE:
    case ActionTypes.BOARD_MEMBERSHIP_UPDATE__SUCCESS:
    case ActionTypes.BOARD_MEMBERSHIP_DELETE_HANDLE:
    case ActionTypes.BOARD_MEMBERSHIP_DELETE__SUCCESS:
      return !userId || payload.boardMembership.userId === userId;
    case ActionTypes.BOARD_MEMBERSHIP_DELETE:
      return payload.isCurrentUser;
    case EntryActionTypes.USER_UPDATE_HANDLE:
    case ActionTypes.USER_UPDATE_HANDLE:
    case ActionTypes.USER_UPDATE__SUCCESS:
      return !userId || payload.user.id === userId;
    default:
      return false;
  }
};

export const snapshotInterrupted = [
  ActionTypes.SOCKET_DISCONNECT_HANDLE,
  ActionTypes.SOCKET_RECONNECT_HANDLE__CORE_FETCH,
  ActionTypes.LOGOUT,
];

// A grant can include the entire project roster and a subscribed board. Drop
// revoked work; for independent changes re-read rather than lose a valid grant.
export function* publishGrant(applyGrant, grant, users) {
  while (true) {
    const { changed } = yield race({
      applied: call(applyGrant, grant, users),
      interrupted: take(snapshotInterrupted),
      // Observe committed deltas, not our own CREATE_HANDLE or another invite.
      changed: take(
        (event) =>
          event.type !== ActionTypes.BOARD_MEMBERSHIP_CREATE_HANDLE &&
          event.type !== ActionTypes.PROJECT_MANAGER_CREATE_HANDLE &&
          isAccessChange(event, grant.userId),
      ),
    });
    if (!changed) return;
    const { type, payload } = changed;
    if (
      ((type === ActionTypes.PROJECT_MANAGER_DELETE_HANDLE ||
        type === ActionTypes.PROJECT_MANAGER_DELETE__SUCCESS) &&
        !grant.boardId &&
        payload.projectManager.id === grant.id) ||
      ((type === ActionTypes.BOARD_MEMBERSHIP_DELETE_HANDLE ||
        type === ActionTypes.BOARD_MEMBERSHIP_DELETE__SUCCESS) &&
        grant.boardId &&
        payload.boardMembership.id === grant.id)
    ) {
      return;
    }
  }
}
