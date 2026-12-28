import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';

import selectors from '../../selectors';
import ActionTypes from '../../constants/ActionTypes';
import Paths from '../../constants/Paths';
import { DiscoveryProvider, useDiscovery } from './useDiscovery';
import Questions from './Questions';
import Interview from './Interview';
import Knowledge from './Knowledge';
import DiscoveryList from './DiscoveryList';
import Overview from './Overview';
import styles from './DiscoveryPage.module.scss';

const views = {
  overview: Overview,
  questions: Questions,
  interview: Interview,
  knowledge: Knowledge,
};

function Workspace() {
  const [t] = useTranslation();
  const { state } = useDiscovery();
  const { search } = useLocation();
  const tab = new URLSearchParams(search).get('tab');
  const current = Object.keys(views).includes(tab) ? tab : 'overview';
  const View = views[current];
  if (!state?.item) {
    return <p role="status">{t('discovery.unavailable')}</p>;
  }
  const { item } = state;

  return (
    <>
      <div className={styles.row}>
        <Link to={Paths.PROJECTS.replace(':id', item.projectId)}>{item.projectName}</Link>
        <span>{t(`discovery.status_${item.status}`)}</span>
      </div>
      <h1>{item.title}</h1>
      <nav className={styles.row}>
        {Object.keys(views).map((name) => (
          <Link
            className={styles.tab}
            key={name}
            aria-current={name === current ? 'page' : undefined}
            to={{ search: `?tab=${name}` }}
          >
            {t(`discovery.tab_${name}`)}
          </Link>
        ))}
      </nav>
      <View key={`${item.isMember}:${item.isManager}`} />
    </>
  );
}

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
      <div className={styles.page}>
        <Link to={Paths.DISCOVERIES}>{t('discovery.myDiscoveries')}</Link>
        {unavailable && (
          <p role="alert">
            {t('discovery.unavailable')}{' '}
            <button
              type="button"
              onClick={() => dispatch({ type: ActionTypes.DISCOVERIES_REFRESH })}
            >
              {t('discovery.retryDiscovery')}
            </button>
          </p>
        )}
        {!unavailable && userId && (
          <Session key={JSON.stringify([userId, discoveryId])} id={discoveryId} />
        )}
      </div>
    </main>
  );
}

export default DiscoveryPage;
