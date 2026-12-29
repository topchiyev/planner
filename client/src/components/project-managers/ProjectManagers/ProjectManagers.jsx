/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import React from 'react';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Button } from 'semantic-ui-react';
import { Tooltip } from '../../../lib/custom-ui';

import selectors from '../../../selectors';
import { usePopupInClosableContext } from '../../../hooks';
import { UserRoles } from '../../../constants/Enums';
import AddStep from './AddStep';
import ActionsStep from './ActionsStep';
import UserAvatar from '../../users/UserAvatar';

import styles from './ProjectManagers.module.scss';

const ProjectManagers = React.memo(() => {
  const projectManagers = useSelector(selectors.selectManagersForCurrentProject);
  const [t] = useTranslation();

  const canManage = useSelector((state) => {
    const user = selectors.selectCurrentUser(state);

    return (
      !!user &&
      !user.isDeactivated &&
      (user.role === UserRoles.ADMIN ||
        selectors.selectIsCurrentUserManagerForCurrentProject(state))
    );
  });

  const AddPopup = usePopupInClosableContext(AddStep);
  const ActionsPopup = usePopupInClosableContext(ActionsStep);

  if (!projectManagers || !canManage) {
    return null;
  }
  const addLabel = t('common.addManager', { context: 'title' });

  return (
    <div className={styles.wrapper}>
      {projectManagers.map((projectManager) => (
        <span key={projectManager.id} className={styles.user}>
          <ActionsPopup projectManagerId={projectManager.id}>
            <UserAvatar
              id={projectManager.user.id}
              size="large"
              isDisabled={!projectManager.isPersisted}
            />
          </ActionsPopup>
        </span>
      ))}
      <AddPopup>
        <Tooltip content={addLabel}>
          <Button icon="add user" aria-label={addLabel} className={styles.addButton} />
        </Tooltip>
      </AddPopup>
    </div>
  );
});

export default ProjectManagers;
