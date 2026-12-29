import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';

import { audienceLabel, unavailable } from './review';
import styles from './Questions.module.scss';

export const audienceType = PropTypes.shape({
  mode: PropTypes.string,
  userIds: PropTypes.arrayOf(PropTypes.string),
  unavailableUserIds: PropTypes.arrayOf(PropTypes.string),
});

export default function RespondentPicker({ roster, value, onChange, topicDefault, clarify }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const members = Array.from(roster).filter(([, name]) =>
    name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const missing = unavailable(value, roster);
  const ids = value.userIds || [];
  const choose = (mode) => onChange({ ...value, mode });
  const radio = (mode, label) => (
    <label htmlFor={`audience-${mode}`} className={styles.check}>
      <input
        id={`audience-${mode}`}
        type="radio"
        name="audience"
        checked={value.mode === mode}
        onChange={() => choose(mode)}
      />
      {label}
    </label>
  );
  return (
    <fieldset>
      <legend>{t(clarify ? 'discovery.directClarify' : 'discovery.directWho')}</legend>
      <p className={styles.meta}>
        {t(clarify ? 'discovery.directRound' : 'discovery.directVisibility')}
      </p>
      {topicDefault &&
        radio(
          'topic',
          t('discovery.directInherit', { names: audienceLabel(topicDefault, roster, t) }),
        )}
      {radio('everyone', t(clarify ? 'discovery.directUndirected' : 'discovery.directEveryone'))}
      {radio('selected', t('discovery.directSelected'))}
      {value.mode === 'topic' && unavailable(topicDefault, roster).length > 0 && (
        <p role="alert">{t('discovery.directCorrectDefault')}</p>
      )}
      {value.mode === 'selected' && (
        <>
          {missing.length > 0 && (
            <div role="alert">
              {t('discovery.directMissing', { size: missing.length })}
              <button
                type="button"
                className={styles.filter}
                onClick={() =>
                  onChange({ mode: 'selected', userIds: ids.filter((id) => !missing.includes(id)) })
                }
              >
                {t('discovery.directRemove')}
              </button>
            </div>
          )}
          <label htmlFor="audience-search">
            {t('discovery.directSearch')}
            <input
              id="audience-search"
              type="search"
              value={query}
              onChange={(event) => {
                event.stopPropagation();
                setQuery(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.preventDefault();
              }}
            />
          </label>
          <div className={styles.meta} role="status">
            {t('discovery.directCount', { size: ids.length - missing.length })}
          </div>
          {!members.length && <p>{t('discovery.directNoMatches')}</p>}
          <div className={styles.memberList}>
            {members.map(([id, name]) => {
              const checked = ids.includes(id) && !missing.includes(id);
              return (
                <label key={id} htmlFor={`respondent-${id}`} className={styles.check}>
                  <input
                    id={`respondent-${id}`}
                    type="checkbox"
                    checked={checked}
                    disabled={missing.includes(id) || (!checked && ids.length >= 100)}
                    onChange={() =>
                      onChange({
                        ...value,
                        userIds: checked ? ids.filter((entry) => entry !== id) : [...ids, id],
                      })
                    }
                  />
                  {name}
                </label>
              );
            })}
          </div>
        </>
      )}
    </fieldset>
  );
}
RespondentPicker.propTypes = {
  roster: PropTypes.instanceOf(Map).isRequired,
  value: audienceType.isRequired,
  onChange: PropTypes.func.isRequired,
  topicDefault: audienceType,
  clarify: PropTypes.bool.isRequired,
};
RespondentPicker.defaultProps = { topicDefault: null };
