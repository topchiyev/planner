/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import { call, put, select } from 'redux-saga/effects';

import { goToProject, goToRoot } from './router';
import request from '../request';
import selectors from '../../../selectors';
import actions from '../../../actions';
import api from '../../../api';

export function* searchProjects(value) {
  yield put(actions.searchProjects(value));
}

export function* updateProjectsOrder(value) {
  yield put(actions.updateProjectsOrder(value));

  const currentUserId = yield select(selectors.selectCurrentUserId);

  try {
    yield call(request, api.updateUser, currentUserId, {
      defaultProjectsOrder: value,
    });
  } catch {
    /* empty */
  }
}

export function* toggleHiddenProjects(isVisible) {
  yield put(actions.toggleHiddenProjects(isVisible));
}

export function* createProject({ name, description }) {
  const data = { name, description };
  yield put(actions.createProject(data));

  let project;
  let projectManagers;

  try {
    ({
      item: project,
      included: { projectManagers },
    } = yield call(request, api.createProject, data));
  } catch (error) {
    yield put(actions.createProject.failure(error));
    return;
  }

  yield put(actions.createProject.success(project, projectManagers));
  yield call(goToProject, project.id);
}

export function* handleProjectCreate({ id }) {
  let project;
  let users;
  let projectManagers;
  let backgroundImages;
  let baseCustomFieldGroups;
  let boards;
  let boardMemberships;
  let customFields;

  try {
    ({
      item: project,
      included: {
        users,
        projectManagers,
        backgroundImages,
        baseCustomFieldGroups,
        boards,
        boardMemberships,
        customFields,
      },
    } = yield call(request, api.getProject, id));
  } catch {
    return;
  }

  yield put(
    actions.handleProjectCreate(
      project,
      users,
      projectManagers,
      backgroundImages,
      baseCustomFieldGroups,
      boards,
      boardMemberships,
      customFields,
    ),
  );
}

export function* updateProject(id, data) {
  yield put(actions.updateProject(id, data));

  let project;
  try {
    ({ item: project } = yield call(request, api.updateProject, id, data));
  } catch (error) {
    yield put(actions.updateProject.failure(id, error));
    return;
  }

  yield put(actions.updateProject.success(project));
}

export function* updateCurrentProject(data) {
  const { projectId } = yield select(selectors.selectPath);

  yield call(updateProject, projectId, data);
}

export function* handleProjectUpdate(project) {
  yield put(actions.handleProjectUpdate(project));
}

export function* deleteProject(id) {
  const { projectId } = yield select(selectors.selectPath);

  // Deletion can be refused by a concurrent board or Discovery creation.
  // Keep the project and its related state until the server confirms.
  let project;
  try {
    ({ item: project } = yield call(request, api.deleteProject, id));
  } catch (error) {
    yield put(actions.deleteProject.failure(id, error));
    return;
  }

  yield put(actions.deleteProject(id));
  if (id === projectId) {
    yield call(goToRoot);
  }
  yield put(actions.deleteProject.success(project));
}

export function* deleteCurrentProject() {
  const { projectId } = yield select(selectors.selectPath);

  yield call(deleteProject, projectId);
}

export function* handleProjectDelete(project) {
  const { projectId } = yield select(selectors.selectPath);

  yield put(actions.handleProjectDelete(project));

  if (project.id === projectId) {
    yield call(goToRoot);
  }
}

export default {
  searchProjects,
  updateProjectsOrder,
  toggleHiddenProjects,
  createProject,
  handleProjectCreate,
  updateProject,
  updateCurrentProject,
  handleProjectUpdate,
  deleteProject,
  deleteCurrentProject,
  handleProjectDelete,
};
