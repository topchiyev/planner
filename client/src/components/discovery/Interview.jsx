import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, LockKeyhole, Paperclip, Users, X } from 'lucide-react';
import isEqual from 'lodash/isEqual';
import PropTypes from 'prop-types';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';

import selectors from '../../selectors';
import { useDiscovery } from './useDiscovery';
import useLeaveGuard from './useLeaveGuard';
import Discussion, { FileLink, Failure, Response } from './InterviewDiscussion';
import ResponseCoverage from './ResponseCoverage';
import styles from './Interview.module.scss';

const fields = (answer = {}) => ({
  text: answer.text || '',
  alternative: answer.alternative || '',
  explanation: answer.explanation || '',
  choices: answer.choices || [],
  fileIds: answer.fileIds || [],
});

const toggle = (values, value) =>
  values.includes(value) ? values.filter((item) => item !== value) : [...values, value];

// A lost PUT response is not proof of failure. Only acknowledge the exact
// submitted snapshot, never whatever happens to be on the server now.
const recover = ({ draft, sent }, item) => {
  if (draft.version === (item?.version ?? 0)) return { draft };
  if (
    sent &&
    item &&
    (!sent.version || item.version === sent.version + 1) &&
    item.baseAnswerRevision === sent.base &&
    isEqual(item.content, sent.content)
  ) {
    return {
      draft: {
        ...draft,
        saved: sent.content,
        savedBase: sent.base,
        version: item.version,
      },
    };
  }
  return { draft, error: 'interviewConflict' };
};

// One writer per mounted question. Acknowledging a snapshot must not mark later keystrokes saved.
const useDraft = (question, own, enabled) => {
  const { state, request, pendingDrafts, refresh } = useDiscovery();
  const path = `/discoveries/${state.item.id}/drafts/${question.id}`;
  const [draft, setDraft] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const latest = useRef();
  latest.current = { request, own, question, refresh };

  const denied = useCallback(
    (err) => {
      if (![401, 403, 404].includes(err?.status)) return false;
      pendingDrafts.clear();
      setDraft(null);
      setError('interviewLoadFailed');
      latest.current.refresh();
      return true;
    },
    [pendingDrafts],
  );

  useLayoutEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    latest.current
      .request('get', path)
      .then(({ item }) => {
        if (!active) return;
        const pending = pendingDrafts.get(path);
        if (pending) {
          const restored = recover(pending, item);
          setDraft(restored.draft);
          setError(restored.error);
          return;
        }
        const { own: answer, question: current } = latest.current;
        const content = {
          ...fields(item ? item.content : answer),
          questionId: current.id,
          promptVersion: item ? item.content.promptVersion : current.promptVersion,
        };
        const base = (item ? item.baseAnswerRevision : answer?.revision) ?? 0;
        setDraft({
          content,
          other: !!content.alternative,
          saved: content,
          version: item ? item.version : 0,
          base,
          savedBase: base,
        });
      })
      .catch((err) => {
        if (active && !denied(err)) setError('interviewLoadFailed');
      });
    return () => {
      active = false;
    };
  }, [enabled, path, attempt, pendingDrafts, denied]);

  const dirty = draft && (draft.content !== draft.saved || draft.base !== draft.savedBase);
  useLayoutEffect(() => {
    if (!draft) return;
    if (dirty || draft.buffer) {
      const sent = pendingDrafts.get(path)?.sent;
      pendingDrafts.set(path, {
        draft,
        sent: sent?.version === draft.version ? sent : null,
      });
    } else {
      pendingDrafts.delete(path);
    }
  }, [draft, dirty, path, pendingDrafts]);

  // A new shared answer blocks publication, not private saves against the old baseline.
  const stale = draft && draft.content.promptVersion !== question.promptVersion;
  useLayoutEffect(() => {
    if (!enabled || !dirty || saving || error || stale) return undefined;
    const { content, version, base } = draft;
    const timer = setTimeout(async () => {
      pendingDrafts.set(path, { draft, sent: draft });
      setSaving(true);
      try {
        const { item } = await latest.current.request('put', path, {
          content,
          version,
          baseAnswerRevision: base,
        });
        setDraft((current) => ({
          ...current,
          saved: content,
          savedBase: base,
          version: item.version,
        }));
      } catch (err) {
        if (mounted.current && !denied(err)) setError('interviewConflict');
      } finally {
        setSaving(false);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [enabled, draft, dirty, saving, error, stale, path, pendingDrafts, denied]);

  const retry = () => {
    setDraft(null);
    setError(null);
    setAttempt(attempt + 1);
  };
  const reload = () => {
    if (!mounted.current) return;
    pendingDrafts.delete(path);
    retry();
  };
  useLeaveGuard({
    busy: saving,
    dirty: !!(dirty || draft?.buffer || (!draft && pendingDrafts.has(path))),
    onDiscard: reload,
  });
  const change = (patch, editor = {}) =>
    setDraft((current) => ({
      ...current,
      ...editor,
      content: { ...current.content, ...patch },
    }));
  return {
    draft,
    change,
    reload,
    error,
    dirty,
    saving,
    retry,
    accept: () => setDraft((current) => ({ ...current, base: own?.revision ?? 0 })),
  };
};

const validResponse = ({ text, alternative, choices }, other, type, options) => {
  if (other) return alternative.trim() && !text && !choices.length;
  if (alternative) return false;
  if (type === 'text') return text.trim() && !choices.length;
  return (
    !text &&
    choices.length &&
    (type === 'multiple' || choices.length === 1) &&
    choices.every((choice) => options.includes(choice))
  );
};

const questionType = PropTypes.shape({
  id: PropTypes.string.isRequired,
  promptVersion: PropTypes.number.isRequired,
  type: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.string),
  state: PropTypes.string.isRequired,
  coverage: PropTypes.shape({
    clarification: PropTypes.arrayOf(PropTypes.shape({ answered: PropTypes.bool })),
  }),
  needsReview: PropTypes.bool,
  reason: PropTypes.string,
  conclusion: PropTypes.shape({ text: PropTypes.string }),
});

function Interview({ workspace }) {
  const {
    state: { item },
  } = useDiscovery();
  const userId = useSelector(selectors.selectCurrentUserId);
  const { selected, skip, navigate } = workspace;
  if (!selected) return null;
  return (
    <FocusedQuestion
      key={JSON.stringify([item.id, userId, item.isMember, item.status, selected.id])}
      question={selected}
      skip={skip}
      navigate={navigate}
    />
  );
}
Interview.propTypes = {
  workspace: PropTypes.shape({
    selected: questionType,
    skip: PropTypes.string,
    navigate: PropTypes.func.isRequired,
  }).isRequired,
};

function FocusedQuestion({ question, skip, navigate }) {
  const [t] = useTranslation();
  const { state, busy, run, upload } = useDiscovery();
  const userId = useSelector(selectors.selectCurrentUserId);
  const { item, answers } = state;
  const writable = item.isMember && item.status === 'active';
  const fieldId = React.useId();
  const fileInput = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [files, setFiles] = useState([]);
  const [notice, setNotice] = useState(null);
  const [revising, setRevising] = useState(false);
  const mine = answers.find(
    (answer) =>
      answer.userId === userId &&
      answer.questionId === question.id &&
      answer.promptVersion === question.promptVersion,
  );
  const { draft, change, reload, error, dirty, saving, retry, accept } = useDraft(
    question,
    mine,
    writable,
  );
  useLeaveGuard({ busy: !!busy || uploading });
  const content = draft?.content;
  const changed = content && content.promptVersion !== question.promptVersion;
  const external = draft && draft.base !== (mine?.revision ?? 0);
  const multiple = question.type === 'multiple';
  const yesNo = question.type === 'yesNo';
  const options = yesNo ? ['yes', 'no'] : question.options || [];
  const blocked = busy || uploading || saving;
  const clarifications = question.coverage?.clarification;
  const received = clarifications?.length && clarifications.every((slot) => slot.answered);
  const shared = mine && !revising && !dirty && !draft?.version && !draft?.buffer && !uploading;
  const valid = content && validResponse(content, draft.other, question.type, options);
  const cannotSubmit =
    blocked ||
    dirty ||
    changed ||
    external ||
    !!error ||
    !valid ||
    !draft?.version ||
    (mine && isEqual(fields(mine), fields(content)));

  // Keep the inactive input outside content: neither PUT nor answer may serialize it.
  const switchMode = (other, choice) => {
    const { text, choices, alternative } = content;
    let buffer = null;
    if (other && (text || choices.length)) buffer = { text, choices };
    if (!other && alternative) buffer = { alternative };
    change(
      {
        text: '',
        choices: [],
        alternative: '',
        ...draft.buffer,
        ...(choice && { choices: [choice] }),
      },
      { other, buffer },
    );
  };
  const choose = (choice) => {
    if (draft.other) switchMode(false, choice);
    else
      change({
        choices: multiple ? toggle(content.choices, choice) : [choice],
      });
  };
  const attach = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const input = event.target;
    input.value = '';
    setUploading(true);
    setNotice(null);
    try {
      const source = await upload(file, question.id);
      setFiles([...files, source]);
      change({ fileIds: [...content.fileIds, source.id] });
    } catch {
      setNotice('interviewUploadFailed');
    } finally {
      setUploading(false);
    }
  };
  const submit = async (event) => {
    event.preventDefault();
    if (cannotSubmit) return;
    setNotice(null);
    try {
      await run('answer', {
        ...content,
        draftVersion: draft.version,
      });
      setNotice('interviewSubmitted');
      setRevising(false);
      setFiles([]);
      reload();
    } catch {
      setNotice('interviewFailed');
    }
  };
  let status = draft?.version ? 'interviewSaved' : 'interviewReady';
  if (dirty) status = 'interviewSaving';
  if (uploading) status = 'interviewUploading';
  const next = skip && (
    <button type="button" disabled={blocked} onClick={() => navigate('interview', skip)}>
      {t(mine ? 'discovery.interviewNextUnanswered' : 'discovery.interviewSkip')}
    </button>
  );
  const alternative = (
    <textarea
      aria-label={t('discovery.interviewAlternative')}
      placeholder={t('discovery.interviewAlternative')}
      rows={3}
      maxLength={20000}
      value={content?.alternative || ''}
      onChange={(e) => change({ alternative: e.target.value })}
    />
  );
  const toggleMode = (
    <button type="button" onClick={() => switchMode(!draft.other)}>
      {t(draft?.other ? 'discovery.interviewPrescribed' : 'discovery.interviewAlternative')}
    </button>
  );
  return (
    <div className={styles.interview}>
      {question.state === 'resolved' && (
        <p>
          <strong>{t('discovery.interviewResolved')}</strong> {question.conclusion?.text}
        </p>
      )}
      {question.state === 'clarification' && (
        <strong>
          {t(received ? 'discovery.responseReceived' : 'discovery.interviewClarification')}
        </strong>
      )}
      {question.needsReview && (
        <p>
          <strong>{t('discovery.interviewReview')}</strong>
        </p>
      )}
      {question.reason && <p>{question.reason}</p>}
      <ResponseCoverage question={question} />
      {!writable && <p>{t('discovery.interviewReadOnly')}</p>}
      {writable && (
        <>
          {error && (
            <div role="alert">
              {t(`discovery.${error}`)}
              <div className={styles.row}>
                <button type="button" disabled={blocked} onClick={retry}>
                  {t('discovery.interviewRetry')}
                </button>
                {draft && (
                  <button type="button" disabled={blocked} onClick={reload}>
                    {t('discovery.interviewReload')}
                  </button>
                )}
              </div>
            </div>
          )}
          {notice === 'interviewFailed' ? (
            <>
              <Failure />
              {!error && (
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => {
                    setNotice(null);
                    reload();
                  }}
                >
                  {t('discovery.interviewReload')}
                </button>
              )}
            </>
          ) : (
            notice && (
              <div role={notice === 'interviewSubmitted' ? 'status' : 'alert'}>
                {t(`discovery.${notice}`)}
              </div>
            )
          )}
          {!draft && !error && <div role="status">{t('discovery.interviewLoading')}</div>}
          {draft && shared && (
            <>
              <strong>{t('discovery.interviewShared')}</strong>
              <Response answer={mine} />
              <div className={styles.actions}>
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => {
                    setRevising(true);
                    setNotice(null);
                    if (external || changed) reload();
                  }}
                >
                  {t('discovery.interviewRevise')}
                </button>
                {next}
              </div>
            </>
          )}
          {draft && !shared && (
            <form onSubmit={submit}>
              {changed && (
                <div role="alert">
                  {t('discovery.interviewChanged')}
                  <p>{content.text || content.alternative || content.choices.join(', ')}</p>
                  <button
                    type="button"
                    disabled={blocked}
                    onClick={() => {
                      const written =
                        question.type === 'text'
                          ? content.alternative
                          : content.alternative || content.text;
                      change(
                        {
                          promptVersion: question.promptVersion,
                          choices: [],
                          text: question.type === 'text' ? content.text : '',
                          alternative: written,
                        },
                        { other: !!written, buffer: null },
                      );
                    }}
                  >
                    {t('discovery.interviewReuse')}
                  </button>
                </div>
              )}
              {external && !changed && (
                <div role="alert">
                  {t('discovery.interviewAnswerChanged')}
                  {mine && <Response answer={mine} />}
                  <button type="button" disabled={blocked} onClick={accept}>
                    {t('discovery.interviewCompared')}
                  </button>
                </div>
              )}
              <fieldset disabled={busy || uploading || changed}>
                <legend className={mine ? undefined : styles.hidden}>
                  {t(mine ? 'discovery.interviewRevise' : 'discovery.interviewAnswer')}
                </legend>
                {question.type === 'text' ? (
                  <>
                    {draft.other ? (
                      alternative
                    ) : (
                      <textarea
                        aria-label={t('discovery.interviewAnswer')}
                        placeholder={t('discovery.interviewAnswer')}
                        rows={4}
                        maxLength={50000}
                        value={content.text}
                        onChange={(e) => change({ text: e.target.value })}
                      />
                    )}
                    {toggleMode}
                  </>
                ) : (
                  <>
                    {!yesNo && (
                      <small>
                        {t(multiple ? 'discovery.interviewMultiple' : 'discovery.interviewSingle')}
                      </small>
                    )}
                    {(!multiple || !draft.other) && (
                      <div className={yesNo ? styles.compact : styles.options}>
                        {options.map((value, i) => (
                          <label htmlFor={`${fieldId}-${i}`} key={value}>
                            <input
                              id={`${fieldId}-${i}`}
                              type={multiple ? 'checkbox' : 'radio'}
                              name="choice"
                              checked={content.choices.includes(value)}
                              onChange={() => choose(value)}
                            />
                            {yesNo
                              ? t(
                                  value === 'yes'
                                    ? 'discovery.interviewYes'
                                    : 'discovery.interviewNo',
                                )
                              : value}
                          </label>
                        ))}
                        {!multiple && (
                          <label htmlFor={`${fieldId}-other`}>
                            <input
                              id={`${fieldId}-other`}
                              type="radio"
                              name="choice"
                              checked={draft.other}
                              onChange={() => switchMode(true)}
                            />
                            {t('discovery.interviewOther')}
                          </label>
                        )}
                      </div>
                    )}
                    {draft.other && alternative}
                    {(multiple || (draft.other && draft.buffer)) && toggleMode}
                  </>
                )}
                {(draft.other || draft.buffer) && (
                  <small>{t('discovery.interviewActiveOnly')}</small>
                )}
                <div className={styles.reason}>
                  <textarea
                    aria-label={t('discovery.interviewExplain')}
                    placeholder={t('discovery.interviewReason')}
                    rows={2}
                    maxLength={50000}
                    value={content.explanation}
                    onChange={(e) => change({ explanation: e.target.value })}
                  />
                  {content.fileIds.map((id, index) => {
                    const name =
                      [...files, ...state.sources].find((file) => file.id === id)?.name ||
                      t('discovery.interviewFile', { number: index + 1 });
                    const detach = t('discovery.interviewDetach', { name });
                    return (
                      <div key={id} className={styles.row}>
                        <FileLink id={id} name={name} />
                        <button
                          type="button"
                          aria-label={detach}
                          title={detach}
                          onClick={() => change({ fileIds: toggle(content.fileIds, id) })}
                        >
                          <X size={18} strokeWidth={1.75} />
                        </button>
                      </div>
                    );
                  })}
                  <div className={styles.tools}>
                    <input
                      type="file"
                      ref={fileInput}
                      hidden
                      aria-label={t('discovery.interviewAttach')}
                      onChange={attach}
                    />
                    <button
                      type="button"
                      aria-label={t('discovery.interviewAttach')}
                      title={t('discovery.interviewAttach')}
                      disabled={content.fileIds.length >= 20}
                      onClick={() => fileInput.current.click()}
                    >
                      <Paperclip size={18} strokeWidth={1.75} />
                    </button>
                    {!error && !changed && (
                      <small role="status">
                        <LockKeyhole size={14} strokeWidth={1.75} />
                        {t(`discovery.${status}`)}
                      </small>
                    )}
                  </div>
                </div>
                <div className={styles.actions}>
                  {next}
                  <button type="submit" className={styles.primary} disabled={cannotSubmit}>
                    {t(mine ? 'discovery.interviewUpdate' : 'discovery.interviewSubmit')}
                    <ArrowUpRight size={18} strokeWidth={1.75} />
                  </button>
                </div>
                <small className={styles.audience}>
                  <Users size={15} strokeWidth={1.75} />
                  {t('discovery.interviewSharing')}
                </small>
              </fieldset>
            </form>
          )}
        </>
      )}
      <Discussion questionId={question.id} promptVersion={question.promptVersion} />
    </div>
  );
}

FocusedQuestion.propTypes = {
  question: questionType.isRequired,
  skip: PropTypes.string,
  navigate: PropTypes.func.isRequired,
};
FocusedQuestion.defaultProps = { skip: null };

export default Interview;
