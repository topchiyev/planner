import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';

import selectors from '../../selectors';
import ActionTypes from '../../constants/ActionTypes';
import Paths from '../../constants/Paths';
import WorkspaceDialog from './WorkspaceDialog';
import styles from './Workspace.module.scss';

function DiscoverySwitcher({ onClose }) {
  const [t] = useTranslation();
  const dispatch = useDispatch();
  const { discoveryId } = useSelector(selectors.selectPath);
  const { items, failed } = useSelector(selectors.selectDiscoveryIndex);
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const results = items?.filter(({ projectName, title }) =>
    [projectName, title].some((value) => value?.toLocaleLowerCase().includes(query)),
  );
  return (
    <WorkspaceDialog title={t('discovery.switchDiscovery')} onClose={onClose}>
      <input
        type="search"
        className={styles.search}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        aria-label={t('discovery.searchDiscoveries')}
        placeholder={t('discovery.searchDiscoveries')}
      />
      <div className={styles.results}>
        {failed && (
          <button
            type="button"
            className={styles.option}
            onClick={() => dispatch({ type: ActionTypes.DISCOVERIES_REFRESH })}
          >
            {t('discovery.retryList')}
          </button>
        )}
        {!items && !failed && <p role="status">{t('discovery.loadingList')}</p>}
        {results?.map(({ id, title, projectName }) => (
          <Link
            key={id}
            className={styles.option}
            to={Paths.DISCOVERY.replace(':id', id)}
            aria-current={id === discoveryId ? 'page' : undefined}
            onClick={(e) => {
              if (id === discoveryId) e.preventDefault();
              onClose();
            }}
          >
            <span>
              {title}
              <small>{projectName}</small>
            </span>
            {id === discoveryId && <Check size={18} />}
          </Link>
        ))}
        {results?.length === 0 && <p role="status">{t('discovery.noMatches')}</p>}
      </div>
    </WorkspaceDialog>
  );
}

DiscoverySwitcher.propTypes = { onClose: PropTypes.func.isRequired };
export default DiscoverySwitcher;
