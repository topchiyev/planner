import { runSaga, stdChannel } from 'redux-saga';

import { handleSocketReconnect } from './socket';
import requests from '../requests';
import ActionTypes from '../../../constants/ActionTypes';

jest.mock('../request', () => () => ({ item: {} }));
jest.mock('../requests', () => ({ fetchCore: jest.fn() }));
jest.mock('../../../api', () => ({ getBootstrap: jest.fn() }));
jest.mock('../../../actions', () => jest.requireActual('../../../actions/socket'));
jest.mock('../../../selectors', () => ({
  selectPath: () => ({ boardId: 'b' }),
  selectCurrentUserId: () => 'u',
  isCurrentModalAvailableForCurrentUser: () => true,
}));

const reconnect = () => {
  const channel = stdChannel();
  const dispatch = jest.fn();
  const task = runSaga({ channel, dispatch, getState: () => ({}) }, handleSocketReconnect);
  return { channel, task, dispatch };
};

test('a live revocation supersedes the pending reconnect roster before it can reach Redux', async () => {
  const projectManager = { id: 'm', projectId: 'p', userId: 'u' };
  let finish;
  const stale = new Promise((resolve) => {
    finish = resolve;
  });
  requests.fetchCore.mockReturnValueOnce(stale).mockResolvedValueOnce({ projectManagers: [] });
  const { channel, task, dispatch } = reconnect();
  channel.put({ type: ActionTypes.PROJECT_MANAGER_DELETE_HANDLE, payload: { projectManager } });
  finish({ projectManagers: [projectManager] });
  await task.toPromise();
  const snapshots = dispatch.mock.calls.filter(
    ([action]) => action.type === ActionTypes.SOCKET_RECONNECT_HANDLE,
  );
  expect(snapshots).toHaveLength(1);
  expect(snapshots[0][0].payload.projectManagers).toEqual([]);
});

test('a second disconnect prevents an old reconnect from marking the socket connected', async () => {
  requests.fetchCore.mockResolvedValueOnce({ projectManagers: [] });
  const { channel, task, dispatch } = reconnect();
  channel.put({ type: ActionTypes.SOCKET_DISCONNECT_HANDLE });
  await task.toPromise();
  expect(dispatch).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: ActionTypes.SOCKET_RECONNECT_HANDLE }),
  );
});
