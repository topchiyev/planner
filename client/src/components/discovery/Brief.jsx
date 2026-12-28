import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';
import { Button } from 'semantic-ui-react';

import useLeaveGuard from './useLeaveGuard';
import styles from './Overview.module.scss';

const fields = ['title', 'description', 'objective', 'scope'];

function Brief({ item, onSave, onCancel }) {
  const [t] = useTranslation();
  const [original] = useState(item);
  const [values, setValues] = useState(() =>
    Object.fromEntries(fields.map((field) => [field, original?.[field] || ''])),
  );
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const stale = original?.revision !== item?.revision || item?.status === 'archived';
  const dirty = fields.some((field) => values[field] !== (original?.[field] || ''));
  // DiscoveryList navigates inside its create callback, before the promise resolves.
  useLeaveGuard({ busy: saving && !!item, dirty: dirty && !saving });

  const submit = async (event) => {
    event.preventDefault();
    if (saving || stale || !values.title.trim()) return;
    setSaving(true);
    setFailed(false);
    try {
      await onSave(values);
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };

  const cancel = () => {
    // Cancel is local, so the router's discard prompt will not run.
    // eslint-disable-next-line no-alert
    if (!dirty || window.confirm(t('discovery.discardBrief'))) onCancel();
  };

  return (
    <form className={styles.form} onSubmit={submit}>
      {fields.map((field) => {
        const Input = field === 'title' ? 'input' : 'textarea';
        return (
          <label key={field} htmlFor={field} className={styles.field}>
            {t(`discovery.brief_${field}`)}
            <Input
              id={field}
              name={field}
              disabled={saving}
              readOnly={stale}
              required={field === 'title'}
              maxLength={field === 'title' ? 256 : 65536}
              value={values[field]}
              onChange={(event) => setValues({ ...values, [field]: event.target.value })}
            />
          </label>
        );
      })}
      {(failed || stale) && (
        <p role="alert">{t(stale ? 'discovery.staleBrief' : 'discovery.writeFailed')}</p>
      )}
      <div className={styles.row}>
        <Button primary type="submit" disabled={saving || stale || !values.title.trim()}>
          {t('discovery.saveBrief')}
        </Button>
        <Button type="button" disabled={saving} onClick={cancel}>
          {t('discovery.cancelBrief')}
        </Button>
      </div>
    </form>
  );
}

Brief.propTypes = {
  item: PropTypes.shape({ revision: PropTypes.number, status: PropTypes.string }),
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};
Brief.defaultProps = { item: null };
export default Brief;
