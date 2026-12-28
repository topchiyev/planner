import React from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from 'semantic-ui-react';

import { groupDiscoveries, interviewPath } from './inbox';

import styles from './DiscoveryInbox.module.scss';

const labels = {
  invite: 'discovery.inboxInvite',
  publish: 'discovery.inboxPublish',
  reopen: 'discovery.inboxReopen',
  mention: 'discovery.inboxMention',
  comment: 'discovery.inboxComment',
};

export const inboxShape = PropTypes.shape({
  items: PropTypes.arrayOf(
    PropTypes.shape({
      discoveryId: PropTypes.string.isRequired,
      revision: PropTypes.number.isRequired,
      title: PropTypes.string.isRequired,
      type: PropTypes.string.isRequired,
      count: PropTypes.number.isRequired,
      topicIds: PropTypes.arrayOf(PropTypes.string).isRequired,
      questionId: PropTypes.string,
    }),
  ).isRequired,
  failed: PropTypes.bool.isRequired,
  refresh: PropTypes.func.isRequired,
  read: PropTypes.func.isRequired,
});

function DiscoveryInbox({ inbox, onClose }) {
  const [t] = useTranslation();
  return (
    <>
      {inbox.failed && <Button fluid onClick={inbox.refresh} content={t('discovery.inboxRetry')} />}
      {groupDiscoveries(inbox.items).map((group) => (
        <section key={group.discoveryId} className={styles.group}>
          <strong>{group.title}</strong>
          {group.alerts.map((alert) => (
            <Link
              key={alert.type}
              to={interviewPath(alert)}
              className={styles.link}
              onClick={onClose}
            >
              {t(labels[alert.type], { total: alert.count })}
              {alert.topicIds.length > 0 && (
                <span className={styles.topics}>
                  {t('discovery.inboxTopics', { total: alert.topicIds.length })}
                </span>
              )}
            </Link>
          ))}
          <Button
            basic
            compact
            size="tiny"
            onClick={() => inbox.read(group)}
            content={t('discovery.inboxRead')}
          />
        </section>
      ))}
    </>
  );
}

DiscoveryInbox.propTypes = {
  inbox: inboxShape.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default DiscoveryInbox;
