import ActionTypes from '../constants/ActionTypes';

const empty = { items: null, failed: false };

// Never merge socket payloads: a change may withdraw the last read path.
// eslint-disable-next-line default-param-last
export default (state = empty, { type, payload }) => {
  switch (type) {
    case ActionTypes.CORE_INITIALIZE:
    case ActionTypes.SOCKET_DISCONNECT_HANDLE:
    case ActionTypes.SOCKET_RECONNECT_HANDLE:
    case ActionTypes.LOGOUT:
      return empty;
    case ActionTypes.DISCOVERIES_REFRESH:
      // Drop all display data immediately. A manager with independent project
      // access can keep the creation form mounted while this read is pending.
      return {
        ...empty,
        pendingParents:
          state.items
            ?.filter((item) => item.isManager)
            .map(({ id, projectId }) => ({ id, projectId })) || state.pendingParents,
      };
    case ActionTypes.DISCOVERIES_LOADED:
      return { items: payload.items, failed: false };
    case ActionTypes.DISCOVERIES_FAILED:
      return { items: null, failed: true };
    default:
      return state;
  }
};
