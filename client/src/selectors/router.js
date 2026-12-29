/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import { createSelector as createReselectSelector } from 'reselect';
import { createSelector as createReduxOrmSelector } from 'redux-orm';

import orm from '../orm';
import { selectCurrentUserId } from './users';
import matchPaths from '../utils/match-paths';
import Paths from '../constants/Paths';

export const selectPathname = ({
  router: {
    location: { pathname },
  },
}) => pathname;

// Current location as a single router-ready string — pathname plus query and
// hash — for the places that hand a whole location around rather than inspect
// its parts (remembering where a login should return to, for one).
export const selectLocationPath = ({
  router: {
    location: { pathname, search, hash },
  },
}) => `${pathname}${search || ''}${hash || ''}`;

export const selectPathsMatch = createReselectSelector(selectPathname, (pathname) =>
  matchPaths(pathname, Object.values(Paths)),
);

export const selectPath = createReduxOrmSelector(
  orm,
  selectPathsMatch,
  (state) => selectCurrentUserId(state),
  (state) => state.discoveries,
  ({ User, Project, Board, Card }, pathsMatch, currentUserId, discoveries) => {
    if (pathsMatch) {
      const currentUserModel = User.withId(currentUserId);

      switch (pathsMatch.pattern.path) {
        case Paths.DISCOVERY: {
          const discoveryId = pathsMatch.params.id;
          const item = discoveries.items?.find(({ id }) => id === discoveryId);
          // During an index refresh only independent full readers can retain
          // their project controls. Never infer a parent from a previous URL.
          const parent = discoveries.pendingParents?.find(({ id }) => id === discoveryId);
          const project = parent && Project.withId(parent.projectId);
          const projectId =
            item?.projectId ||
            (project?.isExternalAccessibleForUser(currentUserModel) ? project.id : null);
          return { discoveryId, projectId };
        }
        case Paths.PROJECTS: {
          const projectModel = Project.withId(pathsMatch.params.id);

          if (discoveries.items?.some(({ projectId }) => projectId === pathsMatch.params.id)) {
            return { projectId: pathsMatch.params.id };
          }

          if (!projectModel || !projectModel.isAvailableForUser(currentUserModel)) {
            return {
              projectId: null,
            };
          }

          return {
            projectId: projectModel.id,
          };
        }
        case Paths.BOARDS: {
          const boardModel = Board.withId(pathsMatch.params.id);

          if (!boardModel || !boardModel.isAvailableForUser(currentUserModel)) {
            return {
              boardId: null,
              projectId: null,
            };
          }

          return {
            boardId: boardModel.id,
            projectId: boardModel.projectId,
          };
        }
        case Paths.CARDS: {
          const cardModel = Card.withId(pathsMatch.params.id);

          if (!cardModel || !cardModel.isAvailableForUser(currentUserModel)) {
            return {
              cardId: null,
              boardId: null,
              projectId: null,
            };
          }

          return {
            cardId: cardModel.id,
            boardId: cardModel.boardId,
            projectId: cardModel.board.projectId,
          };
        }
        default:
      }
    }

    return {};
  },
);

// A Discovery invitation can arrive before any ORM Project. Use the same
// scoped identity for the title without synthesizing a project or a roster.
export const selectDiscoveryProjectName = createReselectSelector(
  (state) => selectPath(state).projectId,
  (state) => state.discoveries.items,
  (id, items) => id && items?.find(({ projectId }) => projectId === id)?.projectName,
);

export default {
  selectDiscoveryProjectName,
  selectPathname,
  selectLocationPath,
  selectPathsMatch,
  selectPath,
};
