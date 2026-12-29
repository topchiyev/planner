import React from 'react';
import PropTypes from 'prop-types';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';

import selectors from '../../selectors';
import { publicationGroups } from './review';
import styles from './Questions.module.scss';

export default function PublicationPreview({ audiences, roster }) {
  const { t } = useTranslation();
  const sender = useSelector(selectors.selectCurrentUserId);
  const groups = publicationGroups(audiences, roster, sender);
  const includesSelf = audiences.some(
    ({ mode, userIds }) => mode === 'everyone' || userIds.includes(sender),
  );
  return (
    <div role="status" className={styles.entry}>
      <strong>{t('discovery.directQuestions', { size: audiences.length })}</strong>
      {groups.length === 1 && groups[0].size === audiences.length ? (
        <> · {t('discovery.directOne', { name: groups[0].name })}</>
      ) : (
        groups.length > 0 && (
          <>
            <div>{t('discovery.directGroups', { size: groups.length })}</div>
            {groups.map(({ id, name, size }) => (
              <div key={id}>
                {name} · {t('discovery.directQuestions', { size })}
              </div>
            ))}
          </>
        )
      )}
      {includesSelf && <div className={styles.meta}>{t('discovery.directSelf')}</div>}
    </div>
  );
}
PublicationPreview.propTypes = {
  audiences: PropTypes.arrayOf(
    PropTypes.shape({ mode: PropTypes.string, userIds: PropTypes.arrayOf(PropTypes.string) }),
  ).isRequired,
  roster: PropTypes.instanceOf(Map).isRequired,
};
