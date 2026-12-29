import { runSaga, stdChannel } from 'redux-saga';

import { initializeCore } from './core';
import { handleBoardMembershipCreate } from './board-memberships';
import { handleProjectManagerCreate } from './project-managers';
import { INITIAL_ACCESS_CHANGED } from './access-snapshot';
import request from '../request';
import requests from '../requests';
import i18n from '../../../i18n';
import ActionTypes from '../../../constants/ActionTypes';
import EntryActionTypes from '../../../constants/EntryActionTypes';

jest.mock('./router', () => ({}));
jest.mock('../request', () => jest.fn());
jest.mock('../requests', () => ({ fetchCore: jest.fn(), fetchBoardByCurrentPath: jest.fn() }));
jest.mock('../../../api', () => ({ getBootstrap: jest.fn(), getProject: jest.fn() }));
jest.mock('../../../i18n', () => ({ changeLanguage: jest.fn(), loadCoreLocale: jest.fn() }));
jest.mock('../../../utils/access-token-storage', () => ({}));
jest.mock('../../../utils/login-redirect-storage', () => ({}));
jest.mock('../../../utils/board-view-memory', () => ({}));
jest.mock('../../../utils/list-scroll-memory', () => ({}));
jest.mock('../../../actions', () => ({
  ...jest.requireActual('../../../actions/core').default,
  ...jest.requireActual('../../../actions/board-memberships').default,
  ...jest.requireActual('../../../actions/project-managers').default,
}));
jest.mock('../../../selectors', () => ({
  selectPath: () => ({ boardId: null }),
  selectCurrentUserId: () => 'u',
  selectBoardIdsByProjectId: () => [],
  selectIsProjectWithIdAvailableForCurrentUser: () => false,
  selectIsProjectWithIdExternalAccessibleForCurrentUser: () => false,
}));

const manager = { id: 'manager', userId: 'u', projectId: 'p' };
const membership = { id: 'membership', userId: 'u', projectId: 'p', boardId: 'b' };
const board = { id: 'b', projectId: 'p' };
const fresh = { user: { id: 'u', language: 'en' }, projectManagers: [], boards: [] };

const start = (service, ...args) => {
  const channel = stdChannel();
  const dispatched = [];
  const dispatch = (action) => {
    dispatched.push(action);
    channel.put(action);
  };
  const task = runSaga({ channel, dispatch, getState: () => ({}) }, service, ...args);
  return { channel, dispatched, task };
};

beforeEach(() => {
  jest.clearAllMocks();
  request.mockReturnValue({
    item: { id: 'p' },
    included: { projectManagers: [manager], boardMemberships: [membership], boards: [board] },
  });
  requests.fetchCore.mockReturnValue(fresh);
});

test('ordinary login publishes the subscribed board without retrying', async () => {
  requests.fetchCore.mockReturnValueOnce({ ...fresh, board });
  const { dispatched, task } = start(initializeCore);
  await task.toPromise();
  expect(requests.fetchCore).toHaveBeenCalledTimes(1);
  expect(dispatched.map(({ type }) => type)).toEqual([
    ActionTypes.CORE_INITIALIZE__BOOTSTRAP_FETCH,
    ActionTypes.CORE_INITIALIZE,
  ]);
  expect(dispatched[1].payload.board).toEqual(board);
});

test.each([
  INITIAL_ACCESS_CHANGED,
  EntryActionTypes.BOARD_CREATE_HANDLE,
  EntryActionTypes.PROJECT_CREATE_HANDLE,
])('%s during locale loading replaces the entire initial snapshot', async (type) => {
  requests.fetchCore.mockReturnValueOnce({ ...fresh, board, projectManagers: [manager] });
  i18n.loadCoreLocale.mockReturnValueOnce(new Promise(() => {}));
  const { channel, dispatched, task } = start(initializeCore);
  expect(i18n.loadCoreLocale).toHaveBeenCalledTimes(1);
  channel.put({ type });
  await task.toPromise();
  const initial = dispatched.filter((event) => event.type === ActionTypes.CORE_INITIALIZE);
  expect(initial).toHaveLength(1);
  expect(initial[0].payload.projectManagers).toEqual([]);
  expect(initial[0].payload.board).toBeUndefined();
});

test('disconnect during login waits for the socket entry event and completes initialization once', async () => {
  requests.fetchCore.mockReturnValueOnce(new Promise(() => {}));
  const { channel, dispatched, task } = start(initializeCore);
  channel.put({ type: ActionTypes.SOCKET_DISCONNECT_HANDLE });
  expect(requests.fetchCore).toHaveBeenCalledTimes(1);
  channel.put({ type: EntryActionTypes.SOCKET_RECONNECT_HANDLE });
  await task.toPromise();
  expect(requests.fetchCore).toHaveBeenCalledTimes(2);
  expect(dispatched.filter(({ type }) => type === ActionTypes.CORE_INITIALIZE)).toHaveLength(1);
});

const grants = [
  [
    handleBoardMembershipCreate,
    membership,
    ActionTypes.BOARD_MEMBERSHIP_DELETE_HANDLE,
    { boardMembership: membership },
  ],
  [
    handleProjectManagerCreate,
    manager,
    ActionTypes.PROJECT_MANAGER_DELETE_HANDLE,
    { projectManager: manager },
  ],
];

test.each(grants)(
  '%p cannot restore a revoked grant after board entry fails',
  async (service, grant, type, payload) => {
    let deny;
    requests.fetchBoardByCurrentPath.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        deny = reject;
      }),
    );
    const { channel, dispatched, task } = start(service, grant);
    expect(requests.fetchBoardByCurrentPath).toHaveBeenCalledTimes(1);
    channel.put({ type, payload });
    deny(new Error('unavailable'));
    await task.toPromise();
    expect(dispatched).toEqual([]);
  },
);

test.each(grants)(
  '%p preserves the subscribed board on an uninterrupted grant',
  async (service, grant) => {
    requests.fetchBoardByCurrentPath.mockReturnValueOnce({ board, project: { id: 'p' } });
    const { dispatched, task } = start(service, grant);
    await task.toPromise();
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].payload.board).toEqual(board);
  },
);
