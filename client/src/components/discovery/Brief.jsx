import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';
import { Button } from 'semantic-ui-react';

import styles from './DiscoveryPage.module.scss';

function Brief({ item, onSave, onCancel }) {
  const [t] = useTranslation();
  const [original] = useState(item);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const stale = original?.revision !== item?.revision;

  const submit = async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setSaving(true);
    try {
      await onSave(data);
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };

  return (
    <form className={styles.panel} onSubmit={submit}>
      {['title', 'description', 'objective', 'scope'].map((field) => {
        const Input = field === 'title' ? 'input' : 'textarea';
        return (
          <label key={field} htmlFor={field} className={styles.field}>
            {t(`discovery.brief_${field}`)}
            <Input
              id={field}
              name={field}
              required={field === 'title'}
              defaultValue={original?.[field] || ''}
            />
          </label>
        );
      })}
      {(failed || stale) && (
        <p role="alert">{t(stale ? 'discovery.staleBrief' : 'discovery.writeFailed')}</p>
      )}
      <Button primary type="submit" disabled={saving || stale}>
        {t('discovery.saveBrief')}
      </Button>
      <Button type="button" disabled={saving} onClick={onCancel}>
        {t('discovery.cancelBrief')}
      </Button>
    </form>
  );
}

Brief.propTypes = {
  item: PropTypes.shape({ revision: PropTypes.number }),
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};
Brief.defaultProps = { item: null };
export default Brief;
