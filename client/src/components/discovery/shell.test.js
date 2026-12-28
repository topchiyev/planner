import { runSaga, stdChannel } from 'redux-saga';

import Paths from '../../constants/Paths';
import ActionTypes from '../../constants/ActionTypes';
import { setLoginRedirect, takeLoginRedirect } from '../../utils/login-redirect-storage';
import socket from '../../api/socket';
import { changeCardLink, createDiscovery, deleteDiscovery } from '../../api/discoveries';
import reducer from '../../reducers/discoveries';
import { selectProjectDiscoveries } from '../../selectors/discoveries';
import { handleLocationChange } from '../../sagas/core/services/router';
import discoveryWatchers from '../../sagas/core/watchers/discoveries';

jest.mock('../../constants/Config', () => ({ BASE_PATH: '/planner' }));
jest.mock('../../api/socket', () => ({ get: jest.fn(), post: jest.fn(), delete: jest.fn() }));
jest.mock('../../selectors/router', () => ({
  selectPathsMatch: (state) => state.match,
  selectPath: (state) => state.path,
}));
jest.mock('../../sagas/core/services/core', () => ({}));
jest.mock('../../lib/redux-router', () => ({}));
jest.mock('../../api', () => ({}));
jest.mock('../../actions', () => ({
  handleLocationChange: (path, board, card, edit) => ({ type: 'location', path, edit }),
}));
jest.mock('../../utils/access-token-storage', () => ({ getAccessToken: () => 'test' }));
jest.mock('../../selectors', () => ({
  selectPathsMatch: (state) => state.match,
  selectIsInitializing: () => false,
  selectCurrentBoard: () => undefined,
  selectBoardIdsForCurrentProject: () => [],
  selectIsSocketDisconnected: (state) => state.disconnected,
}));
jest.mock(
  '../../sagas/core/request',
  () => (method, data) => method(data, { Authorization: 'Bearer test' }),
);

const discovery = { id: 'a', projectId: 'p', revision: 3, isMember: true };
const headers = { Authorization: 'Bearer test' };

describe('Discovery shell', () => {
  test('restores personal and interview links exactly once, respecting base path', () => {
    const storage = new Map();
    global.window = {
      sessionStorage: {
        setItem: storage.set.bind(storage),
        getItem: storage.get.bind(storage),
        removeItem: storage.delete.bind(storage),
      },
    };
    const target = '/planner/discoveries/a?tab=interview&questionId=q#answer';
    setLoginRedirect(target);
    setLoginRedirect(Paths.LOGIN);
    expect(takeLoginRedirect()).toBe(target);
    expect(takeLoginRedirect()).toBeNull();
    setLoginRedirect(Paths.DISCOVERIES);
    expect(takeLoginRedirect()).toBe('/planner/discoveries');
    setLoginRedirect('//host/planner/discoveries/a');
    expect(takeLoginRedirect()).toBeNull();
    delete global.window;
  });

  test.each([Paths.PROJECTS, Paths.DISCOVERY, Paths.DISCOVERIES])(
    '%s does not force board edit mode with zero boards',
    async (path) => {
      const match = { pattern: { path }, pathname: path.replace(':id', 'a') };
      const dispatch = jest.fn();
      await runSaga({ dispatch, getState: () => ({ match }) }, handleLocationChange).toPromise();
      expect(dispatch).toHaveBeenCalledWith({
        type: 'location',
        path: match.pathname,
        edit: false,
      });
    },
  );

  test('Discovery-only project route filters authorized results without a board path', () => {
    const state = {
      match: { pattern: { path: Paths.PROJECTS }, params: { id: 'p' } },
      path: { projectId: null },
      discoveries: { items: [discovery, { id: 'b', projectId: 'other' }] },
    };
    expect(selectProjectDiscoveries(state)).toEqual([discovery]);
    expect(
      selectProjectDiscoveries({
        ...state,
        match: null,
        path: { projectId: 'other', cardId: 'c' },
      }),
    ).toEqual([{ id: 'b', projectId: 'other' }]);
  });

  test('revocation replaces rather than merges cached membership and cancels older reads', async () => {
    const channel = stdChannel();
    let state = reducer(undefined, { type: 'init' });
    let resolveOld;
    const pending = new Promise((resolve) => {
      resolveOld = resolve;
    });
    const dispatch = (action) => {
      state = reducer(state, action);
      channel.put(action);
    };
    const watcher = runSaga(
      { channel, dispatch, getState: () => ({ disconnected: false }) },
      discoveryWatchers,
    );
    socket.get
      .mockResolvedValueOnce({ items: [discovery] })
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce({ items: [{ ...discovery, isMember: false, isManager: true }] })
      .mockResolvedValueOnce({ items: [] });
    dispatch({ type: ActionTypes.CORE_INITIALIZE });
    await Promise.resolve();
    expect(state.items).toEqual([discovery]);
    expect(socket.get).toHaveBeenCalledWith('/discoveries', {}, headers);
    dispatch({ type: ActionTypes.DISCOVERIES_REFRESH });
    expect(state.items).toBeNull();
    dispatch({ type: ActionTypes.DISCOVERIES_REFRESH });
    await Promise.resolve();
    expect(state.items[0].isMember).toBe(false);
    dispatch({ type: ActionTypes.SOCKET_DISCONNECT_HANDLE });
    expect(state.items).toBeNull();
    dispatch({ type: ActionTypes.SOCKET_RECONNECT_HANDLE });
    await Promise.resolve();
    resolveOld({ items: [discovery] });
    await Promise.resolve();
    expect(state.items).toEqual([]);
    watcher.cancel();
  });

  test('creation, both card commands and confirmed deletion use the socket contract', () => {
    const data = { projectId: 'p', title: 'Example' };
    createDiscovery(data, headers);
    expect(socket.post).toHaveBeenCalledWith('/discoveries', data, headers);
    [true, false].forEach((linked) => {
      changeCardLink(discovery, 'c', linked, headers);
      expect(socket.post).toHaveBeenCalledWith(
        '/discoveries/a/commands',
        {
          action: linked ? 'linkCard' : 'unlinkCard',
          data: { cardId: 'c' },
          expectedRevision: 3,
        },
        headers,
      );
    });
    deleteDiscovery(discovery, headers);
    expect(socket.delete).toHaveBeenCalledWith(
      '/discoveries/a',
      { expectedRevision: 3, confirm: true },
      headers,
    );
  });
});
