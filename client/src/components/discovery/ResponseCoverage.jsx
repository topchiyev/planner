import React, { useMemo } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';

import { useDiscovery } from './useDiscovery';
import styles from './ResponseCoverage.module.scss';

const statusKey = (row, clarification, snapshot) => {
  if (row.answered)
    return clarification ? 'discovery.responseClarified' : 'discovery.responseAnswered';
  if (!snapshot && row.pending && row.available !== false) {
    return clarification ? 'discovery.responseWaitingClarification' : 'discovery.responseWaiting';
  }
  return clarification ? 'discovery.responseMissingClarification' : 'discovery.responseMissing';
};

function ResponseCoverage({ question, snapshot }) {
  const [t] = useTranslation();
  const { state } = useDiscovery();
  const { members } = snapshot || state;
  const audience = question.effectiveRespondents || question.respondents;
  const { expected = [], clarification = [] } = question.coverage || {};
  const directed = audience?.mode === 'selected' || expected.length > 0;
  const draft = question.state === 'draft';
  const volunteer =
    !snapshot &&
    state.item.isMember &&
    state.item.status === 'active' &&
    !draft &&
    question.state !== 'obsolete';

  const names = useMemo(() => new Map(members.map(({ id, name }) => [id, name])), [members]);
  const nameOf = ({ userId }) => names.get(userId) || t('discovery.interviewUnknown');
  const unavailable = (
    <span className={styles.warning}> · {t('discovery.responseUnavailable')}</span>
  );

  const group = (rows, followUp) => {
    const first = rows.slice(0, 2).map(nameOf).join(', ');
    const namesLabel =
      rows.length > 2
        ? t('discovery.responseMore', { names: first, total: rows.length - 2 })
        : first;
    const count = {
      answered: rows.filter((row) => row.answered).length,
      total: rows.length,
    };
    return (
      <details key={`${question.id}-${followUp}`}>
        <summary>
          <strong>
            {t(followUp ? 'discovery.responseClarification' : 'discovery.responseExpected', {
              names: namesLabel,
            })}
          </strong>
          {!draft && (
            <>
              {' '}
              ·{' '}
              {t(followUp ? 'discovery.responseClarifiedCount' : 'discovery.responseCount', count)}
            </>
          )}
          {rows.some((row) => row.available === false) && unavailable}
        </summary>
        <ul>
          {rows.map((row) => (
            <li key={row.userId}>
              <bdi>{nameOf(row)}</bdi>
              {!draft && <> · {t(statusKey(row, followUp, snapshot))}</>}
              {row.available === false && unavailable}
            </li>
          ))}
        </ul>
      </details>
    );
  };

  // Draft previews may contain the effective audience without any response rows.
  const primary = expected.length
    ? expected
    : audience?.userIds?.map((userId) => ({
        userId,
        available: !audience.unavailableUserIds?.includes(userId),
      }));
  return (
    <div className={styles.coverage}>
      {directed ? group(primary, false) : <strong>{t('discovery.responseEveryone')}</strong>}
      {clarification.length > 0 && group(clarification, true)}
      {!snapshot && (directed || clarification.length > 0) && (
        <div className={styles.guidance}>
          {t(volunteer ? 'discovery.responseVolunteer' : 'discovery.responseShared')}
        </div>
      )}
    </div>
  );
}

const slot = PropTypes.shape({
  userId: PropTypes.string.isRequired,
  answered: PropTypes.bool,
  available: PropTypes.bool,
  pending: PropTypes.bool,
});
const selection = PropTypes.shape({
  mode: PropTypes.string.isRequired,
  userIds: PropTypes.arrayOf(PropTypes.string),
  unavailableUserIds: PropTypes.arrayOf(PropTypes.string),
});
ResponseCoverage.propTypes = {
  question: PropTypes.shape({
    id: PropTypes.string.isRequired,
    state: PropTypes.string.isRequired,
    respondents: selection,
    effectiveRespondents: selection,
    coverage: PropTypes.shape({
      expected: PropTypes.arrayOf(slot),
      clarification: PropTypes.arrayOf(slot),
    }),
  }).isRequired,
  snapshot: PropTypes.shape({
    members: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.string, name: PropTypes.string }))
      .isRequired,
  }),
};
ResponseCoverage.defaultProps = { snapshot: null };

export default ResponseCoverage;
