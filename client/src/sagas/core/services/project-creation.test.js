import { runSaga } from 'redux-saga';

import { createProject } from './projects';
import { goToProject } from './router';
import socket from '../../../api/socket';
import modalActions from '../../../entry-actions/modals';
import ModalTypes from '../../../constants/ModalTypes';
import form from '../../../reducers/ui/project-create-form';

jest.mock('./router', () => ({ goToProject: jest.fn() }));
jest.mock('../request', () => (api, data) => api(data));
jest.mock('../../../selectors', () => ({}));
jest.mock('../../../api/socket', () => ({ post: jest.fn() }));
jest.mock('../../../api', () => jest.requireActual('../../../api/projects'));
jest.mock('../../../actions', () => jest.requireActual('../../../actions/projects'));

test('project creation submits only name and description, preserving a retry after failure', async () => {
  expect(modalActions.openAddProjectModal().payload).toEqual({ type: ModalTypes.ADD_PROJECT });
  const initial = form(undefined, { type: 'init' });
  expect(initial.data).toEqual({ name: '', description: '' });
  let state = initial;
  const dispatch = (action) => {
    state = form(state, action);
  };
  socket.post.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce({
    item: { id: 'p' },
    included: { projectManagers: [{ id: 'm', projectId: 'p' }] },
  });
  const data = { name: 'Research', description: null };
  const attempt = runSaga({ dispatch }, createProject, data);
  expect(state.isSubmitting).toBe(true);
  await attempt.toPromise();
  expect(socket.post).toHaveBeenCalledWith('/projects', data, undefined);
  expect(state).toEqual({
    data: { name: 'Research', description: '' },
    isSubmitting: false,
    failed: true,
  });
  expect(goToProject).not.toHaveBeenCalled();
  await runSaga({ dispatch }, createProject, data).toPromise();
  expect(state).toEqual(initial);
  expect(goToProject).toHaveBeenCalledWith('p');
});
