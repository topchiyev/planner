import orm from '../orm';
import ActionTypes from '../constants/ActionTypes';
import { BoardContexts, BoardViews } from '../constants/Enums';

jest.mock('../constants/Config', () => ({ BASE_PATH: '' }));
jest.mock('../assets/images/deleted-user.png', () => 'avatar');

const reconnect = (isFetching) => {
  const { Board } = orm.session(orm.getEmptyState());
  const board = { id: 'b', projectId: 'p', defaultView: BoardViews.KANBAN };
  Board.create({ ...board, isFetching, search: 'active search' });
  Board.reducer(
    {
      type: ActionTypes.SOCKET_RECONNECT_HANDLE__CORE_FETCH,
      payload: { currentUserId: 'u', currentBoardId: board.id },
    },
    Board,
  );
  Board.reducer(
    {
      type: ActionTypes.SOCKET_RECONNECT_HANDLE,
      payload: { board: { ...board, isSubscribed: true }, boards: [board] },
    },
    Board,
  );
  return Board.withId(board.id).ref;
};

test('reconnect completes a first fetch interrupted after the loading flag was set', () => {
  expect(reconnect(true)).toMatchObject({
    isFetching: false,
    isSubscribed: true,
    context: BoardContexts.BOARD,
    view: BoardViews.KANBAN,
    search: '',
  });
});

test('reconnect preserves a settled board view', () => {
  expect(reconnect(false)).toMatchObject({
    isFetching: false,
    isSubscribed: true,
    search: 'active search',
  });
});
