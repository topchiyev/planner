/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import upperFirst from 'lodash/upperFirst';
import camelCase from 'lodash/camelCase';
import React, { useCallback, useMemo } from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router';
import { Icon } from 'semantic-ui-react';

import selectors from '../../../selectors';
import entryActions from '../../../entry-actions';
import Paths from '../../../constants/Paths';
import { ProjectBackgroundTypes } from '../../../constants/Enums';

import styles from './ProjectCard.module.scss';
import globalStyles from '../../../styles.module.scss';

const Sizes = {
  SMALL: 'small',
  LARGE: 'large',
};

const ProjectCard = React.memo(
  ({ id, size, isActive, withDescription, withFavoriteButton, className }) => {
    const selectProjectById = useMemo(() => selectors.makeSelectProjectCardById(), []);

    const selectNotificationsTotalByProjectId = useMemo(
      () => selectors.makeSelectNotificationsTotalByProjectId(),
      [],
    );

    const selectBackgroundImageById = useMemo(() => selectors.makeSelectBackgroundImageById(), []);

    const project = useSelector((state) => selectProjectById(state, id));

    const notificationsTotal = useSelector((state) =>
      selectNotificationsTotalByProjectId(state, id),
    );

    const backgroundImageUrl = useSelector((state) => {
      if (project?.backgroundType !== ProjectBackgroundTypes.IMAGE) {
        return null;
      }

      const backgroundImage = selectBackgroundImageById(state, project.backgroundImageId);

      if (!backgroundImage) {
        return null;
      }

      return backgroundImage.thumbnailUrls.outside360;
    });

    const dispatch = useDispatch();

    const handleToggleFavoriteClick = useCallback(() => {
      dispatch(
        entryActions.updateProject(project.id, {
          isFavorite: !project.isFavorite,
        }),
      );
    }, [project, dispatch]);

    if (!project) {
      return null;
    }

    const gradientClass =
      project.backgroundType === ProjectBackgroundTypes.GRADIENT &&
      globalStyles[`background${upperFirst(camelCase(project.backgroundGradient))}`];
    const canFavorite = withFavoriteButton && !project.isHidden && project.isFavorite !== undefined;

    return (
      <div
        className={classNames(
          className,
          styles.wrapper,
          styles[`wrapper${upperFirst(size)}`],
          (gradientClass || backgroundImageUrl) && styles.wrapperWithCover,
          isActive && styles.wrapperActive,
          project.isHidden && styles.wrapperHidden,
        )}
      >
        <Link to={Paths.PROJECTS.replace(':id', id)} className={styles.content}>
          <div
            className={classNames(styles.cover, gradientClass)}
            style={{
              background: backgroundImageUrl && `url("${backgroundImageUrl}") center / cover`,
            }}
          />
          {notificationsTotal > 0 && (
            <span className={styles.notifications}>{notificationsTotal}</span>
          )}
          <div
            className={classNames(styles.information, canFavorite && styles.informationWithSidebar)}
          >
            <div className={styles.title}>{project.name}</div>
            {withDescription && project.description && (
              <div className={styles.description}>{project.description}</div>
            )}
          </div>
        </Link>
        {canFavorite && (
          <button
            type="button"
            aria-label={`★ ${project.name}`}
            className={classNames(
              styles.favoriteButton,
              !project.isFavorite && styles.favoriteButtonAppearable,
            )}
            aria-pressed={project.isFavorite}
            onClick={handleToggleFavoriteClick}
          >
            <Icon
              fitted
              name={project.isFavorite ? 'star' : 'star outline'}
              className={styles.icon}
            />
          </button>
        )}
      </div>
    );
  },
);

ProjectCard.propTypes = {
  id: PropTypes.string.isRequired,
  size: PropTypes.oneOf(Object.values(Sizes)),
  isActive: PropTypes.bool,
  withDescription: PropTypes.bool,
  withFavoriteButton: PropTypes.bool,
  className: PropTypes.string.isRequired,
};

ProjectCard.defaultProps = {
  size: Sizes.LARGE,
  isActive: undefined,
  withDescription: false,
  withFavoriteButton: false,
};

export default ProjectCard;
