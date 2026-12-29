import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';

import selectors from '../../selectors';
import ActionTypes from '../../constants/ActionTypes';
import Paths from '../../constants/Paths';
import { DiscoveryProvider, ReviewRecoveryGuard } from './useDiscovery';
import DiscoveryDeletion from './DiscoveryDeletion';
import Workspace from './Workspace';
import styles from './DiscoveryPage.module.scss';

// Disconnect drops the entire authorized view, but not unacknowledged edits.
// This boundary itself is discarded on account, route or access loss.
function Session({ id }) {
  const disconnected = useSelector(selectors.selectIsSocketDisconnected);
  const [pendingDrafts] = useState(() => new Map());
  if (disconnected) return <ReviewRecoveryGuard pendingDrafts={pendingDrafts} />;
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
        {!unavailable && userId && <Session id={discoveryId} />}
      </main>
    </DiscoveryDeletion>
  );
}

export default DiscoveryPage;
