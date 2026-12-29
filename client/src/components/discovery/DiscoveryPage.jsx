import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';

import selectors from '../../selectors';
import ActionTypes from '../../constants/ActionTypes';
import Paths from '../../constants/Paths';
import { DiscoverySession } from './useDiscovery';
import DiscoveryDeletion from './DiscoveryDeletion';
import Workspace from './Workspace';
import styles from './DiscoveryPage.module.scss';

function DiscoveryPage() {
  const [t] = useTranslation();
  const { discoveryId } = useSelector(selectors.selectPath);
  const dispatch = useDispatch();
  const { items, failed } = useSelector(selectors.selectDiscoveryIndex);
  const unavailable = items && !items.some((item) => item.id === discoveryId);
  const userId = useSelector(selectors.selectCurrentUserId);

  return (
    <DiscoveryDeletion key={JSON.stringify([userId, discoveryId])}>
      <main className={styles.scroll}>
        {failed && (
          <button type="button" onClick={() => dispatch({ type: ActionTypes.DISCOVERIES_REFRESH })}>
            {t('discovery.retryList')}
          </button>
        )}
        {unavailable && (
          <div className={styles.page}>
            <Link to={Paths.ROOT}>{t('action.returnToProjects')}</Link>
            <p role="alert">
              {t('discovery.unavailable')}{' '}
              <button
                type="button"
                onClick={() => dispatch({ type: ActionTypes.DISCOVERIES_REFRESH })}
              >
                {t('discovery.retryDiscovery')}
              </button>
            </p>
          </div>
        )}
        {!unavailable && userId && (
          <DiscoverySession id={discoveryId}>
            <Workspace />
          </DiscoverySession>
        )}
      </main>
    </DiscoveryDeletion>
  );
}

export default DiscoveryPage;
