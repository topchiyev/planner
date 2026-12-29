import { runSaga, stdChannel } from 'redux-saga';

import orm from '../orm';
import ormReducer from '../reducers/orm';
import discoveryReducer from '../reducers/discoveries';
import { listDiscoveries } from '../api/discoveries';
import discoveryWatchers from '../sagas/core/watchers/discoveries';
import { ProjectOrders, UserRoles } from '../constants/Enums';
import ActionTypes from '../constants/ActionTypes';
import {
  selectFilteredProjectIdsByGroupForCurrentUser as grouped,
  selectFilteredProjectIdsForCurrentUser as flat,
  makeSelectProjectCardById,
  selectBoardIdsByProjectId,
  selectIsCurrentUserManagerForCurrentProject as isManager,
} from './projects';
import {
  selectCanCreateProject,
  selectFavoriteProjectIdsForCurrentUser as favorites,
} from './users';

jest.mock('../constants/Config', () => ({ BASE_PATH: '' }));
jest.mock('../assets/images/deleted-user.png', () => 'avatar');
jest.mock('../api/discoveries', () => ({ listDiscoveries: jest.fn() }));
jest.mock('../sagas/core/request', () => (api, data) => api(data));
jest.mock('../selectors', () => ({ selectIsSocketDisconnected: () => false }));

const invite = { id: 'd', projectId: '4', projectName: 'Alpha research', isMember: true };
const card = makeSelectProjectCardById();
const fixture = (role = UserRoles.BOARD_USER) => {
  const session = orm.session(orm.getEmptyState());
  session.User.create({ id: 'u', role, isDeactivated: false });
  return {
    session,
    state: () => ({
      orm: session.state,
      auth: { userId: 'u' },
      core: {
        projectsSearch: '',
        isHiddenProjectsVisible: false,
        projectsOrder: ProjectOrders.BY_DEFAULT,
      },
      discoveries: { items: [] },
    }),
  };
};

test('live invitation reaches Home without a project record, revocation removes even a cached shell', async () => {
  const { session, state } = fixture();
  const channel = stdChannel();
  let discoveries;
  const getState = () => ({ ...state(), discoveries });
  const dispatch = (action) => {
    discoveries = discoveryReducer(discoveries, action);
    channel.put(action);
  };
  const watcher = runSaga({ channel, dispatch, getState }, discoveryWatchers);
  try {
    listDiscoveries
      .mockResolvedValueOnce({ items: [invite, { ...invite, id: 'd2' }] })
      .mockResolvedValueOnce({ items: [] });
    expect(flat(getState())).toEqual([]);
    dispatch({ type: ActionTypes.DISCOVERIES_REFRESH });
    await Promise.resolve();
    expect(flat(getState())).toEqual(['4']);
    expect(grouped(getState())).toEqual({ managed: [], member: ['4'], other: [] });
    expect(card(getState(), '4')).toEqual({ id: '4', name: 'Alpha research' });
    expect(session.Project.count()).toBe(0);
    const search = getState();
    search.core.projectsSearch = 'res,alp';
    expect(flat(search)).toEqual(['4']);
    const hidden = getState();
    hidden.core.isHiddenProjectsVisible = true;
    expect(flat(hidden)).toEqual([]);
    session.Project.create({ id: '4', name: 'Old name', description: 'stale', isFavorite: true });
    expect(favorites(getState())).toEqual([]);
    expect(card(getState(), '4')).toEqual({ id: '4', name: 'Alpha research' });
    expect(selectBoardIdsByProjectId(getState(), '4')).toEqual([]);
    dispatch({ type: ActionTypes.DISCOVERIES_REFRESH });
    expect(flat(getState())).toEqual([]);
    await Promise.resolve();
    expect(grouped(getState()).member).toEqual([]);
    expect(card(getState(), '4')).toBeUndefined();
  } finally {
    watcher.cancel();
  }
});

test('management, board and Discovery membership precede admin-only access, before filtering', () => {
  const { session, state } = fixture(UserRoles.ADMIN);
  ['Zulu', 'Beta research', 'Gamma', 'Alpha research', 'Hidden'].forEach((name, i) => {
    session.Project.create({ id: String(i + 1), name, isHidden: i === 4, isFavorite: i > 0 });
  });
  session.ProjectManager.create({ id: 'm', projectId: '1', userId: 'u' });
  ['1', '2', '2', '5'].forEach((projectId, i) => {
    const id = String(i);
    session.Board.create({ id, projectId, position: i });
    session.BoardMembership.create({ id, boardId: id, userId: 'u' });
  });
  const discoveries = {
    items: ['1', '2', '4', '5']
      .map((projectId) => ({ ...invite, projectId }))
      .concat({ ...invite, projectId: '3', isMember: false }),
  };
  const current = () => ({ ...state(), discoveries });
  expect(grouped(current())).toEqual({ managed: ['1'], member: ['2', '4'], other: ['3'] });
  expect(flat(current())).toEqual(['1', '2', '4', '3']);
  expect(favorites(current())).toEqual(['2', '3', '4']);
  expect(card(current(), '2').name).toBe('Beta research');
  const filtered = current();
  filtered.core.projectsOrder = ProjectOrders.ALPHABETICALLY;
  expect(flat(filtered)).toEqual(['4', '2', '3', '1']);
  const searched = { ...filtered, core: { ...filtered.core, projectsSearch: 'RESEARCH,alpha' } };
  expect(grouped(searched).member).toEqual(['4']);
  expect(flat(searched)).toEqual(['4']);
  const hidden = current();
  hidden.core.isHiddenProjectsVisible = true;
  expect(flat(hidden)).toEqual(['5']);
  expect(grouped(hidden).member).toEqual(['5']);
  session.User.withId('u').update({ role: UserRoles.PROJECT_OWNER });
  expect(grouped(current())).toEqual({ managed: ['1'], member: ['2', '4'], other: [] });
  expect(favorites(current())).toEqual(['2']);
  expect(card(current(), '4')).toEqual({ id: '4', name: 'Alpha research' });
  expect(flat(state())).toEqual(['1', '2']);
  session.User.withId('u').update({ isDeactivated: true });
  expect(flat(current())).toEqual([]);
  expect(favorites(current())).toEqual([]);
});

test.each([
  [UserRoles.ADMIN, true],
  [UserRoles.PROJECT_OWNER, true],
  [UserRoles.BOARD_USER, false],
])('creation eligibility for active %s', (role, expected) => {
  const { session, state } = fixture(role);
  expect(selectCanCreateProject(state())).toBe(expected);
  session.User.withId('u').update({ isDeactivated: true });
  expect(selectCanCreateProject(state())).toBe(false);
});

test('a refused manager removal keeps the grant; successful removal preserves independent admin read', () => {
  const { session, state } = fixture(UserRoles.ADMIN);
  session.Project.create({ id: '1', name: 'Research' });
  session.Board.create({ id: '2', projectId: '1' });
  const projectManager = { id: '3', userId: 'u', projectId: '1' };
  session.ProjectManager.create(projectManager);
  const active = { ...state(), router: { location: { pathname: '/boards/2' } } };
  const pending = ormReducer(active.orm, {
    type: ActionTypes.PROJECT_MANAGER_DELETE,
    payload: { id: '3' },
  });
  const rejected = ormReducer(pending, {
    type: ActionTypes.PROJECT_MANAGER_DELETE__FAILURE,
    payload: { id: '3' },
  });
  expect(isManager({ ...active, orm: rejected })).toBe(true);
  const confirmed = ormReducer(pending, {
    type: ActionTypes.PROJECT_MANAGER_DELETE__SUCCESS,
    payload: { projectManager },
  });
  const next = { ...active, orm: confirmed };
  expect(isManager(next)).toBe(false);
  expect(selectBoardIdsByProjectId(next, '1')).toEqual(['2']);
  expect(grouped(next)).toEqual({ managed: [], member: [], other: ['1'] });
});

test('account removal waits for confirmation and retains the project, board and historical attachment', () => {
  const { session } = fixture();
  session.Project.create({ id: '1', name: 'Alpha' });
  session.ProjectManager.create({ id: 'm', userId: 'u', projectId: '1' });
  session.Board.create({ id: 'b', projectId: '1' });
  session.Attachment.create({ id: 'a', creatorUserId: 'u' });
  const pending = ormReducer(session.state, {
    type: ActionTypes.USER_DELETE,
    payload: { id: 'u' },
  });
  expect(orm.session(pending).ProjectManager.count()).toBe(1);
  const deleted = orm.session(
    ormReducer(pending, { type: ActionTypes.USER_DELETE__SUCCESS, payload: { user: { id: 'u' } } }),
  );
  expect(deleted.ProjectManager.count()).toBe(0);
  expect(deleted.Project.count()).toBe(1);
  expect(deleted.Board.withId('b').projectId).toBe('1');
  expect(deleted.Attachment.withId('a').creatorUserId).toBeNull();
});
