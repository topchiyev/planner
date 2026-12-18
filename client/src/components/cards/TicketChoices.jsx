import React, { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';
import { Button } from 'semantic-ui-react';

import styles from './TicketChoices.module.scss';

const kinds = ['generic', 'featureRequest', 'changeRequest', 'bugFixRequest'];

const TicketChoices = React.memo(({ onSelect, onClose }) => {
  const [t] = useTranslation();
  const panel = useRef(null);
  useEffect(() => {
    panel.current.querySelector('button').focus();
    const outside = (event) => {
      if (!panel.current.contains(event.target)) onClose();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [onClose]);

  return (
    <fieldset ref={panel} className={styles.panel}>
      <legend>{t('ticketing.choose')}</legend>
      {kinds.map((kind) => (
        <Button
          key={kind}
          type="button"
          fluid
          onClick={() => onSelect(kind)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape') onClose();
          }}
        >
          {t(`ticketing.${kind}`)}
        </Button>
      ))}
    </fieldset>
  );
});

TicketChoices.propTypes = {
  onSelect: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default TicketChoices;
