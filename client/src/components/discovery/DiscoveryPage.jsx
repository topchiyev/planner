import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';

import selectors from '../../selectors';
import ActionTypes from '../../constants/ActionTypes';
import Paths from '../../constants/Paths';
import { DiscoveryProvider } from './useDiscovery';
import DiscoveryList from './DiscoveryList';
import Workspace from './Workspace';
import styles from './DiscoveryPage.module.scss';

// Disconnect drops the entire authorized view, but not unacknowledged edits.
// This boundary itself is discarded on account, route or access loss.
function Session({ id }) {
  const disconnected = useSelector(selectors.selectIsSocketDisconnected);
  const [pendingDrafts] = useState(() => new Map());
  if (disconnected) return null;
  return (
    <DiscoveryProvider id={id} pendingDrafts={pendingDrafts}>
      <Workspace />
    </DiscoveryProvider>
  );
}

Session.propTypes = { id: PropTypes.string.isRequired };

function DiscoveryPage() {
  const [t] = useTranslation();
  const { discoveryId } = useSelector(selectors.selectPath);
  const dispatch = useDispatch();
  const { items } = useSelector(selectors.selectDiscoveryIndex);
  const unavailable = items && !items.some((item) => item.id === discoveryId);
  const userId = useSelector(selectors.selectCurrentUserId);
  if (!discoveryId) {
    return <DiscoveryList />;
  }

  return (
    <main className={styles.scroll}>
      {unavailable && (
        <div className={styles.page}>
          <Link to={Paths.DISCOVERIES}>{t('discovery.myDiscoveries')}</Link>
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
        <Session key={JSON.stringify([userId, discoveryId])} id={discoveryId} />
      )}
    </main>
  );
}

export default DiscoveryPage;
