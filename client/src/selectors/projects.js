/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import { createSelector } from 'redux-orm';
import { createSelector as createReselectSelector } from 'reselect';

import orm from '../orm';
import { selectPath } from './router';
import { ORDER_BY_ARGS_BY_PROJECTS_ORDER, selectCurrentUserId } from './users';
import { selectDiscoveryIndex } from './discoveries';
import { selectIsHiddenProjectsVisible, selectProjectsOrder, selectProjectsSearch } from './core';
import { ProjectGroups } from '../constants/Enums';
import { isLocalId } from '../utils/local-id';

export const selectProjects = createSelector(orm, ({ Project }) => Project.all().toRefArray());

export const makeSelectProjectById = () =>
  createSelector(
    orm,
    (_, id) => id,
    ({ Project }, id) => {
      const projectModel = Project.withId(id);

      if (!projectModel) {
        return projectModel;
      }

      return projectModel.ref;
    },
  );

export const selectProjectById = makeSelectProjectById();

export const makeSelectBoardIdsByProjectId = () =>
  createSelector(
    orm,
    (_, id) => id,
    (state) => selectCurrentUserId(state),
    ({ Project, User }, id, currentUserId) => {
      if (!id) {
        return id;
      }

      const projectModel = Project.withId(id);

      if (!projectModel) {
        return projectModel;
      }

      const currentUserModel = User.withId(currentUserId);

      return projectModel
        .getBoardsModelArrayAvailableForUser(currentUserModel)
        .map((boardModel) => boardModel.id);
    },
  );

export const selectBoardIdsByProjectId = makeSelectBoardIdsByProjectId();

// The project index can lag an invitation or retain a revoked shell. Use only
// current membership summaries and never merge stale ORM detail into an identity.
const selectDiscoveryProjects = createReselectSelector(selectDiscoveryIndex, (index) => {
  const projects = new Map();
  index?.items?.forEach(({ projectId, projectName, isMember }) => {
    if (isMember) {
      projects.set(projectId, { id: projectId, name: projectName });
    }
  });
  return projects;
});

const homeInputs = [
  orm,
  selectCurrentUserId,
  selectProjectsSearch,
  selectIsHiddenProjectsVisible,
  selectProjectsOrder,
  selectDiscoveryProjects,
];

const projectId = ({ id }) => id;

export const selectFilteredProjectIdsForCurrentUser = createSelector(
  ...homeInputs,
  ({ User }, id, search, hidden, order, discoveries) =>
    User.withId(id)
      ?.getFilteredProjectsModelArray(
        search,
        hidden,
        ORDER_BY_ARGS_BY_PROJECTS_ORDER[order],
        discoveries,
      )
      .map(projectId) || [],
);

export const selectFilteredProjectIdsByGroupForCurrentUser = createSelector(
  ...homeInputs,
  ({ User }, id, search, hidden, order, discoveries) => {
    const groups = User.withId(id)?.getFilteredSeparatedProjectsModelArray(
      search,
      hidden,
      ORDER_BY_ARGS_BY_PROJECTS_ORDER[order],
      discoveries,
    );
    return {
      [ProjectGroups.MANAGED]: groups?.managerProjectModels.map(projectId) || [],
      [ProjectGroups.MEMBER]: groups?.membershipProjectModels.map(projectId) || [],
      [ProjectGroups.OTHER]: groups?.adminProjectModels.map(projectId) || [],
    };
  },
);

export const makeSelectProjectCardById = () =>
  createSelector(
    orm,
    (_, id) => id,
    selectCurrentUserId,
    selectDiscoveryProjects,
    ({ Project, User }, id, userId, discoveries) => {
      const user = User.withId(userId);
      if (!user || user.isDeactivated) {
        return null;
      }
      const project = Project.withId(id);
      if (project?.isAvailableForUser(user)) {
        return project.ref;
      }
      return discoveries.get(id);
    },
  );

export const makeSelectNotificationsTotalByProjectId = () =>
  createSelector(
    orm,
    (_, id) => id,
    (state) => selectCurrentUserId(state),
    ({ Project, User }, id, currentUserId) => {
      const projectModel = Project.withId(id);

      if (!projectModel) {
        return projectModel;
      }

      const currentUserModel = User.withId(currentUserId);
      const boardsModels = projectModel.getBoardsModelArrayAvailableForUser(currentUserModel);

      return boardsModels.reduce(
        (result, boardModel) => result + boardModel.getUnreadNotificationsQuerySet().count(),
        0,
      );
    },
  );

export const selectNotificationsTotalByProjectId = makeSelectNotificationsTotalByProjectId();

export const makeSelectIsProjectWithIdAvailableForCurrentUser = () =>
  createSelector(
    orm,
    (_, id) => id,
    (state) => selectCurrentUserId(state),
    ({ Project, User }, id, currentUserId) => {
      const projectModel = Project.withId(id);

      if (!projectModel) {
        return false;
      }

      const currentUserModel = User.withId(currentUserId);
      return projectModel.isAvailableForUser(currentUserModel);
    },
  );

export const selectIsProjectWithIdAvailableForCurrentUser =
  makeSelectIsProjectWithIdAvailableForCurrentUser();

export const makeSelectIsProjectWithIdExternalAccessibleForCurrentUser = () =>
  createSelector(
    orm,
    (_, id) => id,
    (state) => selectCurrentUserId(state),
    ({ Project, User }, id, currentUserId) => {
      const projectModel = Project.withId(id);

      if (!projectModel) {
        return false;
      }

      const currentUserModel = User.withId(currentUserId);
      return projectModel.isExternalAccessibleForUser(currentUserModel);
    },
  );

export const selectIsProjectWithIdExternalAccessibleForCurrentUser =
  makeSelectIsProjectWithIdExternalAccessibleForCurrentUser();

export const selectCurrentProject = createSelector(
  orm,
  (state) => selectPath(state).projectId,
  ({ Project }, id) => {
    if (!id) {
      return id;
    }

    const projectModel = Project.withId(id);

    if (!projectModel) {
      return projectModel;
    }

    return projectModel.ref;
  },
);

export const selectManagersForCurrentProject = createSelector(
  orm,
  (state) => selectPath(state).projectId,
  ({ Project }, id) => {
    if (!id) {
      return id;
    }

    const projectModel = Project.withId(id);

    if (!projectModel) {
      return projectModel;
    }

    return projectModel
      .getManagersQuerySet()
      .toModelArray()
      .map((projectManagerModel) => ({
        ...projectManagerModel.ref,
        isPersisted: !isLocalId(projectManagerModel.id),
        user: projectManagerModel.user.ref,
      }));
  },
);

export const selectManagerUserIdsForCurrentProject = createSelector(
  orm,
  (state) => selectPath(state).projectId,
  ({ Project }, id) => {
    if (!id) {
      return id;
    }

    const projectModel = Project.withId(id);

    if (!projectModel) {
      return projectModel;
    }

    return projectModel
      .getManagersQuerySet()
      .toRefArray()
      .map((projectManager) => projectManager.userId);
  },
);

export const selectBackgroundImageIdsForCurrentProject = createSelector(
  orm,
  (state) => selectPath(state).projectId,
  ({ Project }, id) => {
    if (!id) {
      return id;
    }

    const projectModel = Project.withId(id);

    if (!projectModel) {
      return projectModel;
    }

    return projectModel
      .getBackgroundImagesQuerySet()
      .toRefArray()
      .map((backgroundImage) => backgroundImage.id);
  },
);

export const selectBaseCustomFieldGroupIdsForCurrentProject = createSelector(
  orm,
  (state) => selectPath(state).projectId,
  ({ Project }, id) => {
    if (!id) {
      return id;
    }

    const projectModel = Project.withId(id);

    if (!projectModel) {
      return projectModel;
    }

    return projectModel
      .getBaseCustomFieldGroupsQuerySet()
      .toRefArray()
      .map((baseCustomFieldGroup) => baseCustomFieldGroup.id);
  },
);

export const selectBaseCustomFieldGroupsForCurrentProject = createSelector(
  orm,
  (state) => selectPath(state).projectId,
  ({ Project }, id) => {
    if (!id) {
      return id;
    }

    const projectModel = Project.withId(id);

    if (!projectModel) {
      return projectModel;
    }

    return projectModel
      .getBaseCustomFieldGroupsQuerySet()
      .toRefArray()
      .map((baseCustomFieldGroup) => ({
        ...baseCustomFieldGroup,
        isPersisted: !isLocalId(baseCustomFieldGroup.id),
      }));
  },
);

export const selectBoardIdsForCurrentProject = createSelector(
  orm,
  (state) => selectPath(state).projectId,
  (state) => selectCurrentUserId(state),
  ({ Project, User }, id, currentUserId) => {
    if (!id) {
      return id;
    }

    const projectModel = Project.withId(id);

    if (!projectModel) {
      return projectModel;
    }

    const currentUserModel = User.withId(currentUserId);

    return projectModel
      .getBoardsModelArrayAvailableForUser(currentUserModel)
      .map((boardModel) => boardModel.id);
  },
);

export const selectIsCurrentUserManagerForCurrentProject = createSelector(
  orm,
  (state) => selectPath(state).projectId,
  (state) => selectCurrentUserId(state),
  ({ Project, User }, id, currentUserId) => {
    const user = currentUserId && User.withId(currentUserId);
    if (!id || !user || user.isDeactivated) {
      return false;
    }

    return !!Project.withId(id)?.hasManagerWithUserId(currentUserId);
  },
);

export default {
  selectProjects,
  makeSelectProjectById,
  selectProjectById,
  makeSelectBoardIdsByProjectId,
  selectBoardIdsByProjectId,
  selectFilteredProjectIdsForCurrentUser,
  selectFilteredProjectIdsByGroupForCurrentUser,
  makeSelectProjectCardById,
  makeSelectNotificationsTotalByProjectId,
  selectNotificationsTotalByProjectId,
  makeSelectIsProjectWithIdAvailableForCurrentUser,
  selectIsProjectWithIdAvailableForCurrentUser,
  makeSelectIsProjectWithIdExternalAccessibleForCurrentUser,
  selectIsProjectWithIdExternalAccessibleForCurrentUser,
  selectCurrentProject,
  selectManagersForCurrentProject,
  selectManagerUserIdsForCurrentProject,
  selectBackgroundImageIdsForCurrentProject,
  selectBaseCustomFieldGroupIdsForCurrentProject,
  selectBaseCustomFieldGroupsForCurrentProject,
  selectBoardIdsForCurrentProject,
  selectIsCurrentUserManagerForCurrentProject,
};
