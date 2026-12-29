import reduce from './index';
import reduceOrm from './orm';
import orm from '../orm';
import { selectNotificationIdsForCurrentUser } from '../selectors/users';
import ActionTypes from '../constants/ActionTypes';
import { UserRoles } from '../constants/Enums';

jest.mock('../lib/redux-router/ReduxRouter', () => () => null);
jest.mock('./router', () => () => ({}));
jest.mock('./auth', () => () => ({ userId: 'u' }));
jest.mock('../constants/Config', () => ({ BASE_PATH: '' }));
jest.mock('../assets/images/deleted-user.png', () => 'avatar');

const membership = { id: 'm', boardId: 'a', projectId: 'p', userId: 'u' };
const manager = { id: 'pm', projectId: 'p', userId: 'u' };
const notification = {
  id: 'n',
  boardId: 'a',
  cardId: 'c',
  userId: 'u',
  isRead: false,
  data: { text: 'private comment' },
};
const revoke = {
  type: ActionTypes.BOARD_MEMBERSHIP_DELETE_HANDLE,
  payload: { boardMembership: membership, isCurrentUser: true },
};

const fixture = (role = UserRoles.BOARD_USER, managed = false) => {
  const state = reduce(undefined, { type: 'init' });
  const session = orm.session(state.orm);
  session.User.create({ id: 'u', role });
  session.Project.create({ id: 'p' });
  if (managed) session.ProjectManager.create(manager);
  session.Board.create({ id: 'a', projectId: 'p', isFetching: false });
  session.Board.create({ id: 'b', projectId: 'p', isFetching: false });
  session.BoardMembership.create(membership);
  session.BoardMembership.create({ id: 'other', boardId: 'b', userId: 'u' });
  session.List.create({ id: 'l', boardId: 'a' });
  session.Card.create({ id: 'c', boardId: 'a', listId: 'l' });
  session.Activity.create({ id: 'event', boardId: 'a' });
  session.Notification.create(notification);
  return { ...state, orm: session.state };
};

test('initialization replaces a revoked pre-login roster instead of merging stale socket records', () => {
  const prior = fixture(UserRoles.PROJECT_OWNER, true);
  expect(orm.session(prior.orm).ProjectManager.idExists('pm')).toBe(true);
  const current = orm.session(
    reduceOrm(prior.orm, {
      type: ActionTypes.CORE_INITIALIZE,
      payload: {
        user: { id: 'u', role: UserRoles.PROJECT_OWNER },
        users: [],
        webhooks: [],
        projects: [{ id: 'new', name: 'Current project' }],
        projectManagers: [],
        backgroundImages: [],
        baseCustomFieldGroups: [],
        boards: [],
        boardMemberships: [],
        lists: [],
        cards: [],
        labels: [],
        cardMemberships: [],
        cardLabels: [],
        taskLists: [],
        tasks: [],
        attachments: [],
        customFieldGroups: [],
        customFields: [],
        customFieldValues: [],
        notifications: [],
      },
    }),
  );
  expect(current.Project.idExists('new')).toBe(true);
  expect(current.Project.idExists('p')).toBe(false);
  expect(current.ProjectManager.idExists('pm')).toBe(false);
  expect(current.Board.idExists('a')).toBe(false);
  expect(current.BoardMembership.idExists('m')).toBe(false);
  expect(current.Notification.idExists('n')).toBe(false);
});

test('revocation removes cached content and late notifications; reinvitation needs a subscribed fetch', () => {
  const initial = fixture();
  expect(selectNotificationIdsForCurrentUser(initial)).toEqual(['n']);
  const removed = reduce(initial, revoke);
  const staleFetch = reduce(removed, {
    type: ActionTypes.LOCATION_CHANGE_HANDLE,
    payload: {
      board: { id: 'a', projectId: 'p' },
      boardMemberships: [membership],
      cards: [{ id: 'c', boardId: 'a' }],
    },
  });
  const late = reduce(staleFetch, {
    type: ActionTypes.NOTIFICATION_CREATE_HANDLE,
    payload: { notification, users: [] },
  });
  expect(selectNotificationIdsForCurrentUser(late)).toEqual([]);
  const session = orm.session(late.orm);
  expect(session.Notification.count()).toBe(0);
  expect(session.Card.count()).toBe(0);
  expect(session.Activity.count()).toBe(0);
  expect(session.Board.withId('a')).toBeNull();
  const invited = reduce(late, {
    type: ActionTypes.BOARD_MEMBERSHIP_CREATE_HANDLE,
    payload: {
      boardMembership: { ...membership, id: 'new' },
      isProjectAvailable: true,
      boards: [{ id: 'a', projectId: 'p' }],
    },
  });
  const { Board } = orm.session(invited.orm);
  expect(Board.withId('a').isFetching).toBeNull();
  expect(Board.withId('b').isFetching).toBe(false);
});

test.each([ActionTypes.PROJECT_MANAGER_DELETE_HANDLE, ActionTypes.PROJECT_MANAGER_DELETE__SUCCESS])(
  'independent management retains notifications until %s; another membership survives',
  (type) => {
    const managed = reduce(fixture(UserRoles.PROJECT_OWNER, true), revoke);
    expect(selectNotificationIdsForCurrentUser(managed)).toEqual(['n']);
    const removed = reduce(managed, { type, payload: { projectManager: manager } });
    const session = orm.session(removed.orm);
    expect(session.Board.withId('a')).toBeNull();
    expect(session.Board.withId('b').isFetching).toBe(false);
    expect(session.Notification.count()).toBe(0);
  },
);

test('admin read survives membership loss but not demotion, even with pre-demotion IDs', () => {
  const admin = reduce(fixture(UserRoles.ADMIN), revoke);
  expect(selectNotificationIdsForCurrentUser(admin)).toEqual(['n']);
  const demoted = reduce(admin, {
    type: ActionTypes.USER_UPDATE_HANDLE,
    payload: {
      user: { id: 'u', role: UserRoles.BOARD_USER },
      projectIds: ['p'],
      boardIds: ['a', 'b'],
    },
  });
  expect(orm.session(demoted.orm).Notification.count()).toBe(0);
  expect(orm.session(demoted.orm).Board.withId('b').isFetching).toBe(false);
});
