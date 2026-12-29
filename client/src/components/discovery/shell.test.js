import { runSaga, stdChannel } from 'redux-saga';

import { interviewPath } from './inbox';
import { workspaceRoute, workspaceSearch } from './selection';
import Paths from '../../constants/Paths';
import ActionTypes from '../../constants/ActionTypes';
import { setLoginRedirect, takeLoginRedirect } from '../../utils/login-redirect-storage';
import socket from '../../api/socket';
import discoveryQuery from '../../api/discovery-query';
import {
  changeCardLink,
  createDiscovery,
  deleteDiscovery,
  listDiscoveries,
} from '../../api/discoveries';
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
  test.each(['interview', 'questions', 'overview', 'knowledge'])(
    'legacy %s links override lifecycle',
    (tab) => {
      expect(workspaceRoute(`?tab=${tab}`, { status: 'archived' })).toEqual({
        tab,
        panel: '',
        questionId: null,
      });
    },
  );

  test.each([
    ['draft', true, 'questions'],
    ['active', true, 'interview'],
    ['active', false, 'questions'],
    ['completed', true, 'knowledge'],
    ['archived', false, 'knowledge'],
  ])('bare card and boardless entry: %s membership %s', (status, isMember, tab) => {
    const link = Paths.DISCOVERY.replace(':id', 'a');
    const url = new URL(link, 'https://planner.invalid');
    expect(url.pathname).toBe('/planner/discoveries/a');
    expect(workspaceRoute(url.search, { status, isMember }).tab).toBe(tab);
  });

  test('invitations enter Answer, notifications retain their exact target across panels', () => {
    const alert = { discoveryId: 'a', type: 'invite' };
    const item = { status: 'draft' };
    expect(interviewPath(alert)).toBe('/planner/discoveries/a?tab=interview');
    const search = (data) => new URL(interviewPath(data), 'https://planner.invalid').search;
    expect(workspaceRoute(search(alert), item)).toMatchObject({
      tab: 'interview',
      questionId: null,
    });
    const target = search({ ...alert, questionId: 'q&1' });
    expect(workspaceRoute(target, item).questionId).toBe('q&1');
    const panel = workspaceSearch(target, 'knowledge', 'q&1', 'notes');
    expect(workspaceRoute(panel, item)).toEqual({
      tab: 'knowledge',
      panel: 'notes',
      questionId: 'q&1',
    });
    expect(workspaceSearch(panel, 'interview', null)).toBe('?tab=interview');
  });

  test('restores individual links once but not the retired list, respecting base path', () => {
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
    expect(takeLoginRedirect()).toBeNull();
    storage.set('planner:loginRedirect', Paths.DISCOVERIES);
    expect(takeLoginRedirect()).toBeNull();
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

  test('GET filters and cursors reach the Sails query string, not its virtual body', () => {
    listDiscoveries({ cardId: '23' }, headers);
    expect(socket.get).toHaveBeenCalledWith('/discoveries?cardId=23', {}, headers);
    expect(discoveryQuery('/d/drafts', { after: 'a+b=' })).toBe('/d/drafts?after=a%2Bb%3D');
    expect(discoveryQuery('/d', { view: 'history', throughRevision: 7 })).toBe(
      '/d?view=history&throughRevision=7',
    );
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
