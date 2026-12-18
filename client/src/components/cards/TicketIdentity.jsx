import React from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';

import styles from './TicketIdentity.module.scss';

const TicketIdentity = React.memo(({ code, kind, details }) => {
  const [t] = useTranslation();
  if (!code && !details) return null;
  const label = t(`ticketing.${kind || 'generic'}`);
  return (
    <span className={styles.identity}>
      {code && (
        <span
          className={styles.code}
          data-kind={kind}
          title={label}
          aria-label={`${label}: ${code}`}
        >
          {code}
        </span>
      )}
      {details && <span className={styles.kind}>{label}</span>}
    </span>
  );
});

TicketIdentity.propTypes = {
  code: PropTypes.string,
  kind: PropTypes.string,
  details: PropTypes.bool,
};

TicketIdentity.defaultProps = {
  code: undefined,
  kind: undefined,
  details: false,
};

export default TicketIdentity;
