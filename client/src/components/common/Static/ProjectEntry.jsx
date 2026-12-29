import React, { useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, Loader } from 'semantic-ui-react';

import selectors from '../../../selectors';
import Paths from '../../../constants/Paths';
import useProjectTabs from '../../boards/Boards/useProjectTabs';
import styles from './Static.module.scss';

// Only /projects/:id selects a default. Explicit board, card and Discovery
// locations never mount this component, even while their parent is unknown.
function ProjectEntry() {
  const [t] = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const projectId = useSelector(selectors.selectDiscoveryProjectId);
  const manager = useSelector(selectors.selectIsCurrentUserManagerForCurrentProject);
  const { items, error, refresh } = useProjectTabs(projectId);
  const resolved = useRef(false);
  const afterDeletion = location.state?.afterDiscoveryDelete;

  useEffect(() => {
    if (!items || resolved.current) return;
    // Stay on a previously empty project if someone creates the first tab
    // while a form is open. The creator selects their own confirmed result.
    resolved.current = true;
    const [first] = items;
    if (first) {
      const path = first.type === 'board' ? Paths.BOARDS : Paths.DISCOVERY;
      navigate(
        { pathname: path.replace(':id', first.id), search: location.search, hash: location.hash },
        { replace: true, state: afterDeletion ? null : location.state },
      );
    } else if (afterDeletion) {
      // Consume the fallback on a successful empty landing, too. Later access
      // changes are external events, not part of this deletion.
      navigate(location.pathname, { replace: true });
    }
  }, [items, location, navigate, afterDeletion]);

  if (error) {
    const unavailable =
      [401, 403, 404].includes(error.status) ||
      ['E_UNAUTHORIZED', 'E_FORBIDDEN', 'E_NOT_FOUND'].includes(error.code);
    if (afterDeletion && unavailable) return <Navigate to={Paths.ROOT} replace />;
    return (
      <main className={styles.message}>
        <p role="alert">
          {unavailable
            ? t('common.projectNotFound', { context: 'title' })
            : t('discovery.projectTabsFailed', { defaultValue: 'Could not load this project.' })}
        </p>
        <Button onClick={refresh}>{t('discovery.retryDiscovery')}</Button>
        <Link to={Paths.ROOT}>{t('action.returnToProjects')}</Link>
      </main>
    );
  }
  if (!items || (items.length && !resolved.current)) return <Loader active size="big" />;
  return (
    <main className={styles.message}>
      <h1 className={styles.messageTitle}>
        {items.length
          ? t('discovery.selectProjectTab', { defaultValue: 'Choose a project tab.' })
          : t('discovery.emptyProject', { defaultValue: 'No boards or discoveries yet.' })}
      </h1>
      {manager && !items.length && (
        <p>
          {t('discovery.startProject', { defaultValue: 'Use + to create a board or discovery.' })}
        </p>
      )}
    </main>
  );
}

export default ProjectEntry;
