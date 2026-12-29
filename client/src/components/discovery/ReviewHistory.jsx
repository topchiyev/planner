import React, { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';

import { useDiscovery } from './useDiscovery';
import ResponseCoverage from './ResponseCoverage';
import { key, matchesPin, answerBody, excerpt, citedAnswer } from './review';
import styles from './Questions.module.scss';

export const author = (members, id, t) =>
  members.find((member) => member.id === id)?.name || t('discovery.treeUnknown');

export function AnswerFiles({ ids }) {
  const { t } = useTranslation();
  const {
    state: { sources, item },
    download,
  } = useDiscovery();
  const [failed, setFailed] = useState(false);
  const save = async (id, name) => {
    setFailed(false);
    try {
      await download(`/discoveries/${item.id}/files/${id}`, name);
    } catch {
      setFailed(true);
    }
  };
  return (
    <>
      {ids.map((id, index) => {
        const name =
          sources.find((source) => source.id === id)?.name ||
          t('discovery.treeAttachment', { number: index + 1 });
        return (
          <button type="button" key={id} onClick={() => save(id, name)}>
            {name}
          </button>
        );
      })}
      {failed && <p role="alert">{t('discovery.interviewDownloadFailed')}</p>}
    </>
  );
}
AnswerFiles.propTypes = { ids: PropTypes.arrayOf(PropTypes.string) };
AnswerFiles.defaultProps = { ids: [] };

function Citation({ answerId, revision, deferred }) {
  const { t } = useTranslation();
  const {
    state: { item, answers, members },
    request,
  } = useDiscovery();
  const current = answers.find((answer) => answer.id === answerId);
  const exact = current && matchesPin(current, { answerId, revision }) ? current : null;
  const [saved, setSaved] = useState(null);
  const [attempt, setAttempt] = useState(deferred ? 0 : 1);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (exact || !attempt) return undefined;
    let cancelled = false;
    citedAnswer(request, item.id, { answerId, revision }, () => cancelled)
      .then((record) => {
        if (!cancelled) {
          setSaved(record);
          setFailed(!record);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [exact, attempt, request, item.id, answerId, revision]);
  const answer = exact || saved;
  const label = `${author(members, answer?.userId || current?.userId, t)} · ${t('discovery.treeReference', { revision })}`;
  if (!answer)
    return (
      <div>
        {label}{' '}
        {attempt > 0 && !failed ? (
          <span role="status">{t('discovery.treeLoading')}</span>
        ) : (
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}
          >
            {failed ? t('discovery.treeRetry') : t('discovery.treeInspect')}
          </button>
        )}
        {failed && <span role="alert">{t('discovery.treeUnavailable')}</span>}
      </div>
    );
  const body = answerBody(answer, t);
  return (
    <details>
      <summary>
        {label} · {excerpt(body)}
      </summary>
      <div className={styles.meta}>
        {answer.prompt} {answer.options?.join(' · ')}
      </div>
      <div className={styles.copy}>{body}</div>
      <AnswerFiles ids={answer.fileIds} />
    </details>
  );
}
Citation.propTypes = {
  answerId: PropTypes.string.isRequired,
  revision: PropTypes.number.isRequired,
  deferred: PropTypes.bool.isRequired,
};

export function RecordDetails({ record, historical, navigate }) {
  const { t } = useTranslation();
  const {
    state: { readGeneration, topics, questions, members },
  } = useDiscovery();
  const { conclusion, reason, replacementId, topicId, parentId, position } = record;
  const replacement = replacementId && questions.find((q) => q.id === replacementId);
  return (
    <>
      {historical && (
        <>
          <strong>{record.prompt}</strong>
          <div>
            {t(key(record.state))} · {t(key(record.type))} ·{' '}
            {t('discovery.treeVersion', { version: record.promptVersion })}
          </div>
          <ResponseCoverage question={record} snapshot={{ members }} />
          <div>{record.options?.join(' · ')}</div>
          <div className={styles.meta}>
            {t('discovery.treeLocation', {
              topic:
                topics.find((topic) => topic.id === topicId)?.title ||
                t('discovery.treeUnavailable'),
              parent: parentId
                ? questions.find((q) => q.id === parentId)?.prompt || t('discovery.treeUnavailable')
                : t('discovery.treeRoot'),
              position,
            })}
          </div>
          {record.needsReview && <span className={styles.review}>{t('discovery.treeReview')}</span>}
        </>
      )}
      {reason && (
        <div className={styles.copy}>
          {t('discovery.treeReason')}: {reason}
        </div>
      )}
      {replacementId && (
        <div>
          {t('discovery.treeReplacement')}:{' '}
          {replacement ? (
            <button type="button" onClick={() => navigate('questions', replacementId)}>
              {replacement.prompt}
            </button>
          ) : (
            t('discovery.treeUnavailable')
          )}
        </div>
      )}
      {conclusion && (
        <div className={styles.conclusion}>
          <strong>{t('discovery.treeConclusion')}</strong>
          <div className={styles.copy}>{conclusion.text}</div>
          {conclusion.reason && conclusion.reason !== reason && <div>{conclusion.reason}</div>}
          {conclusion.evidence.map(({ answerId, revision }) => (
            <Citation
              key={`${readGeneration}:${answerId}:${revision}`}
              answerId={answerId}
              revision={revision}
              deferred={historical}
            />
          ))}
        </div>
      )}
    </>
  );
}

RecordDetails.propTypes = {
  record: PropTypes.shape({
    conclusion: PropTypes.shape({
      text: PropTypes.string,
      reason: PropTypes.string,
      evidence: PropTypes.arrayOf(
        PropTypes.shape({
          answerId: PropTypes.string,
          revision: PropTypes.number,
        }),
      ),
    }),
    reason: PropTypes.string,
    replacementId: PropTypes.string,
    topicId: PropTypes.string,
    parentId: PropTypes.string,
    position: PropTypes.number,
    prompt: PropTypes.string,
    type: PropTypes.string,
    state: PropTypes.string,
    promptVersion: PropTypes.number,
    options: PropTypes.arrayOf(PropTypes.string),
    needsReview: PropTypes.bool,
  }).isRequired,
  historical: PropTypes.bool,
  navigate: PropTypes.func.isRequired,
};
RecordDetails.defaultProps = { historical: false };

export function QuestionHistory({ entityId, navigate }) {
  const { t } = useTranslation();
  const {
    state: { item, members },
    request,
  } = useDiscovery();
  const [versions, setVersions] = useState([]);
  const [next, setNext] = useState();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = async () => {
    setFailed(false);
    setLoading(true);
    try {
      const page = await request('get', `/discoveries/${item.id}`, {
        view: 'history',
        kind: 'question',
        throughRevision: item.revision,
        entityId,
        ...(next ? { after: next } : {}),
      });
      setVersions((prev) => [...prev, ...page.items]);
      setNext(page.next || null);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };
  const initialLoad = useRef(load);
  useEffect(() => {
    if (initialLoad.current) {
      initialLoad.current();
      initialLoad.current = null;
    }
  }, []);
  return (
    <div className={styles.versions}>
      {versions.map((version) => (
        <div key={`${version.revision}:${version.ordinal}`} className={styles.entry}>
          <div className={styles.meta}>
            {t('discovery.treeRevision', {
              revision: version.revision,
              name: author(members, version.userId, t),
              channel: version.channel,
              time: new Date(version.createdAt).toLocaleString(),
            })}
          </div>
          {version.record ? (
            <RecordDetails record={version.record} historical navigate={navigate} />
          ) : (
            t('discovery.treeUnavailable')
          )}
          {version.reason && version.reason !== version.record?.reason && (
            <div>{version.reason}</div>
          )}
        </div>
      ))}
      {!versions.length && next === null && t('discovery.treeUnavailable')}
      {failed && <div role="alert">{t('discovery.treeUnavailable')}</div>}
      {next !== null && (
        <button type="button" disabled={loading} onClick={load}>
          {loading && t('discovery.treeLoading')}
          {!loading && failed && t('discovery.treeRetry')}
          {!loading && !failed && t('discovery.treeNext')}
        </button>
      )}
    </div>
  );
}

QuestionHistory.propTypes = {
  entityId: PropTypes.string.isRequired,
  navigate: PropTypes.func.isRequired,
};
