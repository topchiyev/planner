/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import React, { useCallback, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Button } from 'semantic-ui-react';

import selectors from '../../../selectors';
import entryActions from '../../../entry-actions';
import ConfirmationStep from '../../common/ConfirmationStep';
import UserAvatar from '../../users/UserAvatar';

import styles from './ActionsStep.module.scss';

const ActionsStep = React.memo(({ projectManagerId, onClose }) => {
  const selectProjectManagerById = useMemo(() => selectors.makeSelectProjectManagerById(), []);
  const projectManager = useSelector((state) => selectProjectManagerById(state, projectManagerId));
  const user = useSelector(
    (state) => projectManager && selectors.selectUserById(state, projectManager.userId),
  );
  const currentUserId = useSelector(selectors.selectCurrentUserId);
  const canDelete = useSelector(
    (state) =>
      selectors.selectManagersForCurrentProject(state)?.filter(({ isPersisted }) => isPersisted)
        .length > 1,
  );
  const dispatch = useDispatch();
  const [t] = useTranslation();
  const [confirming, setConfirming] = useState(false);

  const handleDeleteConfirm = useCallback(() => {
    dispatch(entryActions.deleteProjectManager(projectManagerId));
    onClose();
  }, [projectManagerId, dispatch, onClose]);

  if (!user) {
    return null;
  }
  const isCurrentUser = user.id === currentUserId;
  if (confirming && canDelete) {
    return (
      <ConfirmationStep
        title={isCurrentUser ? 'common.leaveProject' : 'common.removeManager'}
        content={
          isCurrentUser
            ? 'common.areYouSureYouWantToLeaveProject'
            : 'common.areYouSureYouWantToRemoveThisManagerFromProject'
        }
        buttonContent={isCurrentUser ? 'action.leaveProject' : 'action.removeManager'}
        onConfirm={handleDeleteConfirm}
        onBack={() => setConfirming(false)}
      />
    );
  }

  return (
    <>
      <span className={styles.user}>
        <UserAvatar id={user.id} size="large" />
      </span>
      <span className={styles.content}>
        <div className={styles.name}>{user.name}</div>
        {user.username && <div className={styles.username}>@{user.username}</div>}
      </span>
      {canDelete && (
        <Button
          fluid
          content={isCurrentUser ? t('action.leaveProject') : t('action.removeFromProject')}
          className={styles.button}
          onClick={() => setConfirming(true)}
        />
      )}
    </>
  );
});

ActionsStep.propTypes = {
  projectManagerId: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default ActionsStep;
