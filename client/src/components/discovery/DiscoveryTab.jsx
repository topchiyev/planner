import React from 'react';
import { useSelector } from 'react-redux';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from 'semantic-ui-react';

import selectors from '../../selectors';
import Paths from '../../constants/Paths';
import styles from './DiscoveryPage.module.scss';

function DiscoveryTab() {
  const [t] = useTranslation();
  const projectId = useSelector(selectors.selectDiscoveryProjectId);
  const discoveries = useSelector(selectors.selectProjectDiscoveries);
  const manager = useSelector(selectors.selectIsCurrentUserManagerForCurrentProject);
  const board = useSelector(selectors.selectCurrentBoard);

  if (!manager && !discoveries.length) {
    return null;
  }

  return (
    <Link
      className={styles.tab}
      aria-current={!board ? 'page' : undefined}
      to={Paths.PROJECTS.replace(':id', projectId)}
    >
      <Icon name="compass outline" />
      {t('discovery.discoveries')}
    </Link>
  );
}

export default DiscoveryTab;
