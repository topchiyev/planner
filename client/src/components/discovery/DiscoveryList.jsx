import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, Icon } from 'semantic-ui-react';

import selectors from '../../selectors';
import ActionTypes from '../../constants/ActionTypes';
import Paths from '../../constants/Paths';
import { createDiscovery } from '../../api/discoveries';
import Brief from './Brief';
import styles from './DiscoveryPage.module.scss';

function DiscoveryList({ projectId, children }) {
  const [t] = useTranslation();
  const { items, failed } = useSelector(selectors.selectDiscoveryIndex);
  const projectItems = useSelector(selectors.selectProjectDiscoveries);
  const manager = useSelector(selectors.selectIsCurrentUserManagerForCurrentProject);
  const token = useSelector(selectors.selectAccessToken);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const list = projectId ? projectItems : items;
  const refresh = () => dispatch({ type: ActionTypes.DISCOVERIES_REFRESH });

  const create = async (data) => {
    const { id } = await createDiscovery(
      { ...data, projectId },
      { Authorization: `Bearer ${token}` },
    );
    refresh();
    navigate(Paths.DISCOVERY.replace(':id', id));
  };

  return (
    <main className={styles.scroll}>
      <div className={styles.page}>
        <div className={styles.row}>
          <h1>{t(projectId ? 'discovery.discoveries' : 'discovery.myDiscoveries')}</h1>
          {projectId && manager && !creating && (
            <Button primary onClick={() => setCreating(true)}>
              <Icon name="plus" />
              {t('discovery.newDiscovery')}
            </Button>
          )}
          {children}
        </div>
        {projectId && manager && creating && (
          <Brief onSave={create} onCancel={() => setCreating(false)} />
        )}
        {failed && <Button onClick={refresh}>{t('discovery.retryList')}</Button>}
        {!items && !failed && <p role="status">{t('discovery.loadingList')}</p>}
        {items && !list.length && <p>{t('discovery.emptyList')}</p>}
        {list?.map(({ id, title, status, projectName, objective, progress, unreadCount }) => (
          <Link className={styles.entry} key={id} to={Paths.DISCOVERY.replace(':id', id)}>
            <div className={styles.row}>
              <strong>{title}</strong>
              <span>{projectName}</span>
              <span>{t(`discovery.status_${status}`)}</span>
              <span>{progress ? t('discovery.progressSummary', progress) : '—'}</span>
              {unreadCount > 0 && (
                <strong>{t('discovery.unreadSummary', { count: unreadCount })}</strong>
              )}
            </div>
            {objective && <p>{objective}</p>}
          </Link>
        ))}
      </div>
    </main>
  );
}

DiscoveryList.propTypes = { projectId: PropTypes.string, children: PropTypes.node };
DiscoveryList.defaultProps = { projectId: null, children: null };
export default DiscoveryList;
