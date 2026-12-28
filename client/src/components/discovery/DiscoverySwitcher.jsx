import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Compass, FolderOpen } from 'lucide-react';

import selectors from '../../selectors';
import Paths from '../../constants/Paths';
import WorkspaceDialog from './WorkspaceDialog';
import styles from './Workspace.module.scss';

function DiscoverySwitcher() {
  const [t] = useTranslation();
  const { discoveryId } = useSelector(selectors.selectPath);
  const { items } = useSelector(selectors.selectDiscoveryIndex);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const current = items?.find((item) => item.id === discoveryId);
  if (!current) return null;
  const results = items.filter(({ projectName, title }) =>
    [projectName, title].some((value) =>
      value?.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
    ),
  );
  const close = () => {
    setOpen(false);
    setSearch('');
  };
  return (
    <div className={styles.switcher}>
      <Link to={Paths.PROJECTS.replace(':id', current.projectId)} className={styles.project}>
        {current.projectName}
      </Link>
      <button
        type="button"
        className={styles.title}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t('discovery.switchDiscovery')}
        onClick={() => setOpen(true)}
      >
        <span>{current.title}</span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <WorkspaceDialog title={t('discovery.switchDiscovery')} onClose={close}>
          <input
            type="search"
            className={styles.search}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={t('discovery.searchDiscoveries')}
            placeholder={t('discovery.searchDiscoveries')}
          />
          <div className={styles.results}>
            {results.map(({ id, title, projectName }) => (
              <Link
                key={id}
                className={styles.option}
                to={Paths.DISCOVERY.replace(':id', id)}
                aria-current={id === discoveryId ? 'page' : undefined}
                onClick={(e) => {
                  if (id === discoveryId) e.preventDefault();
                  close();
                }}
              >
                <span>
                  {title}
                  <small>{projectName}</small>
                </span>
                {id === discoveryId && <Check size={18} />}
              </Link>
            ))}
            {!results.length && <p role="status">{t('discovery.noMatches')}</p>}
          </div>
          <Link
            className={styles.option}
            onClick={close}
            to={Paths.PROJECTS.replace(':id', current.projectId)}
          >
            <FolderOpen size={18} />
            {current.projectName}
          </Link>
          <Link className={styles.option} onClick={close} to={Paths.DISCOVERIES}>
            <Compass size={18} />
            {t('discovery.myDiscoveries')}
          </Link>
        </WorkspaceDialog>
      )}
    </div>
  );
}

export default DiscoverySwitcher;
