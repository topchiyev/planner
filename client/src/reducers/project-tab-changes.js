import ActionTypes from '../constants/ActionTypes';

// Track invalidations, not a second cache of authorized data. A local write
// may have no socket echo; optimistic board edits aren't committed results.
const initial = { changed: 0, invalidated: 0 };

// eslint-disable-next-line default-param-last
export default (state = initial, { type }) => {
  switch (type) {
    case ActionTypes.CORE_INITIALIZE:
    case ActionTypes.LOGOUT:
      return initial;
    case ActionTypes.BOARD_CREATE__SUCCESS:
    case ActionTypes.BOARD_CREATE_HANDLE:
    case ActionTypes.BOARD_UPDATE__SUCCESS:
    case ActionTypes.BOARD_UPDATE_HANDLE:
    case ActionTypes.BOARD_MEMBERSHIP_CREATE__SUCCESS:
    case ActionTypes.BOARD_MEMBERSHIP_CREATE_HANDLE:
      return { ...state, changed: state.changed + 1 };
    // discoveryUpdate and the current user/manager/project watchers all
    // dispatch DISCOVERIES_REFRESH. An empty event can mean loss of access.
    case ActionTypes.SOCKET_RECONNECT_HANDLE:
    case ActionTypes.DISCOVERIES_REFRESH:
    case ActionTypes.BOARD_DELETE__SUCCESS:
    case ActionTypes.BOARD_DELETE_HANDLE:
    case ActionTypes.BOARD_MEMBERSHIP_DELETE__SUCCESS:
    case ActionTypes.BOARD_MEMBERSHIP_DELETE_HANDLE:
    case ActionTypes.PROJECT_DELETE__SUCCESS:
    case ActionTypes.PROJECT_DELETE_HANDLE:
      return { ...state, invalidated: state.invalidated + 1 };
    default:
      return state;
  }
};
