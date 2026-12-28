/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import React, { useCallback } from 'react';
import PropTypes from 'prop-types';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Button } from 'semantic-ui-react';
import { Popup } from '../../../lib/custom-ui';

import selectors from '../../../selectors';
import entryActions from '../../../entry-actions';
import DiscoveryInbox, { inboxShape } from '../../discovery/DiscoveryInbox';
import Item from './Item';

import styles from './NotificationsStep.module.scss';

const NotificationsStep = React.memo(({ discoveryInbox, onClose }) => {
  const notificationIds = useSelector(selectors.selectNotificationIdsForCurrentUser);

  const hasDiscoveries = discoveryInbox.items.length > 0 || discoveryInbox.failed;
  const dispatch = useDispatch();
  const [t] = useTranslation();

  const handleDeleteAllClick = useCallback(() => {
    dispatch(entryActions.deleteAllNotifications());
  }, [dispatch]);

  return (
    <>
      <Popup.Header>
        {t('common.notifications', {
          context: 'title',
        })}
      </Popup.Header>
      <Popup.Content>
        {notificationIds.length > 0 || hasDiscoveries ? (
          <>
            <div className={styles.items}>
              <DiscoveryInbox inbox={discoveryInbox} onClose={onClose} />
              {notificationIds.map((notificationId) => (
                <Item key={notificationId} id={notificationId} onClose={onClose} />
              ))}
            </div>
            {notificationIds.length > 0 && (
              <Button
                fluid
                content={t(hasDiscoveries ? 'discovery.inboxCards' : 'action.dismissAll')}
                className={styles.deleteAllButton}
                onClick={handleDeleteAllClick}
              />
            )}
          </>
        ) : (
          t('common.noUnreadNotifications')
        )}
      </Popup.Content>
    </>
  );
});

NotificationsStep.propTypes = {
  discoveryInbox: inboxShape.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default NotificationsStep;
