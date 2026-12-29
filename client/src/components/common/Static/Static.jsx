/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import React, { useRef } from 'react';
import classNames from 'classnames';
import { useSelector } from 'react-redux';
import { Loader } from 'semantic-ui-react';
import { useTransitioning } from '../../../lib/hooks';

import selectors from '../../../selectors';
import { BoardViews } from '../../../constants/Enums';
import Paths from '../../../constants/Paths';
import DiscoveryPage from '../../discovery/DiscoveryPage';
import Home from '../Home';
import GhostError from '../GhostError';
import Board from '../../boards/Board';
import ProjectEntry from './ProjectEntry';

import styles from './Static.module.scss';

const Static = React.memo(() => {
  const { cardId, projectId, discoveryId } = useSelector(selectors.selectPath);
  const match = useSelector(selectors.selectPathsMatch);
  const board = useSelector(selectors.selectCurrentBoard);
  const isFetching = useSelector(selectors.selectIsContentFetching);
  const favorites = useSelector(selectors.selectIsFavoritesActiveForCurrentUser);
  const wrapperRef = useRef(null);
  const handleTransitionEnd = useTransitioning(wrapperRef, styles.wrapperTransitioning, [
    favorites,
  ]);

  const header = favorites ? styles.wrapperDiscoveryWithFavorites : styles.wrapperDiscovery;
  const project = favorites ? styles.wrapperProjectWithFavorites : styles.wrapperProject;
  const workspace = projectId ? project : header;
  let wrapperClassNames;
  let contentNode;

  if (discoveryId !== undefined) {
    wrapperClassNames = [workspace, styles.wrapperVertical];
    contentNode = <DiscoveryPage />;
  } else if (match?.pattern.path === Paths.PROJECTS) {
    wrapperClassNames = [workspace, styles.wrapperFlex, styles.wrapperLoader];
    contentNode = <ProjectEntry key={match.params.id} />;
  } else if (isFetching) {
    wrapperClassNames = [workspace, styles.wrapperLoader];
    contentNode = <Loader active size="huge" />;
  } else if (projectId === undefined) {
    wrapperClassNames = [favorites && styles.wrapperWithFavorites, styles.wrapperVertical];
    contentNode = <Home />;
  } else if (cardId === null || !board) {
    wrapperClassNames = [header, styles.wrapperFlex];
    contentNode = (
      <GhostError message={cardId === null ? 'common.cardNotFound' : 'common.boardNotFound'} />
    );
  } else if (board.isFetching !== false) {
    wrapperClassNames = [workspace, styles.wrapperLoader];
    contentNode = <Loader active size="big" />;
  } else {
    wrapperClassNames = [
      favorites ? styles.wrapperBoardWithFavorites : styles.wrapperBoard,
      [BoardViews.GRID, BoardViews.LIST].includes(board.view) && styles.wrapperVertical,
      styles.wrapperFlex,
    ];
    contentNode = <Board />;
  }

  return (
    <div
      ref={wrapperRef}
      className={classNames(styles.wrapper, ...wrapperClassNames)}
      onTransitionEnd={handleTransitionEnd}
    >
      {contentNode}
    </div>
  );
});

export default Static;
