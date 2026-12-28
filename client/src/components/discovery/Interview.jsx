import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import isEqual from 'lodash/isEqual';
import PropTypes from 'prop-types';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';

import selectors from '../../selectors';
import { useDiscovery } from './useDiscovery';

import styles from './Interview.module.scss';

const byPosition = (a, b) => a.position - b.position || a.id.localeCompare(b.id);

// A retired node still provides context and may have live descendants.
const buildQueue = (topics, questions) => {
  const children = new Map();
  const byId = new Map();
  questions.forEach((question) => {
    if (question.state !== 'draft') {
      byId.set(question.id, question);
      const key = question.parentId ? `q:${question.parentId}` : `t:${question.topicId}`;
      if (!children.has(key)) children.set(key, []);
      children.get(key).push(question);
    }
  });
  const queue = [];
  const stack = [];
  const pushChildren = (key) => {
    children
      .get(key)
      ?.sort(byPosition)
      .reverse()
      .forEach((child) => stack.push(child));
  };
  [...topics]
    .sort(byPosition)
    .reverse()
    .forEach(({ id }) => pushChildren(`t:${id}`));
  while (stack.length) {
    const node = stack.pop();
    if (node.state !== 'obsolete') queue.push(node);
    pushChildren(`q:${node.id}`);
  }
  return { queue, byId };
};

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
      draft: { ...draft, saved: sent.content, savedBase: sent.base, version: item.version },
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
    if (dirty) {
      const sent = pendingDrafts.get(path)?.sent;
      pendingDrafts.set(path, { draft, sent: sent?.version === draft.version ? sent : null });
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
  const change = (patch) =>
    setDraft((current) => ({
      ...current,
      content: { ...current.content, ...patch },
    }));
  return {
    draft,
    change,
    reload,
    error,
    dirty,
    retry,
    accept: () => setDraft((current) => ({ ...current, base: own?.revision ?? 0 })),
  };
};

function FileLink({ id, name }) {
  const [t] = useTranslation();
  const { state, download } = useDiscovery();
  const [failed, setFailed] = useState(false);
  const open = async () => {
    setFailed(false);
    try {
      await download(`/discoveries/${state.item.id}/files/${id}`, name);
    } catch {
      setFailed(true);
    }
  };
  return (
    <>
      <button type="button" onClick={open}>
        {name}
      </button>
      {failed && <span role="alert">{t('discovery.interviewDownloadFailed')}</span>}
    </>
  );
}
FileLink.propTypes = { id: PropTypes.string.isRequired, name: PropTypes.string.isRequired };

function Failure() {
  const [t] = useTranslation();
  const { refresh } = useDiscovery();
  return (
    <div role="alert">
      {t('discovery.interviewFailed')}
      <button type="button" onClick={() => refresh().catch(() => {})}>
        {t('discovery.interviewRefresh')}
      </button>
    </div>
  );
}

function CommentForm({ answerId, comment, onClose }) {
  const [t] = useTranslation();
  const { state, run, busy } = useDiscovery();
  const userId = useSelector(selectors.selectCurrentUserId);
  const others = state.members.filter((member) => member.id !== userId);
  const fieldId = React.useId();
  const [text, setText] = useState(comment?.text || '');
  const [mentions, setMentions] = useState(comment?.mentionUserIds || []);
  const [revision] = useState(comment?.revision);
  const [failed, setFailed] = useState(false);
  const changed = revision !== comment?.revision;
  const post = async (event) => {
    event.preventDefault();
    setFailed(false);
    try {
      await run('comment', {
        ...(comment && { id: comment.id }),
        answerId,
        text,
        mentionUserIds: mentions.filter((id) => others.some((member) => member.id === id)),
      });
      setText('');
      setMentions([]);
      onClose();
    } catch {
      setFailed(true);
    }
  };
  return (
    <form onSubmit={post}>
      <label htmlFor={fieldId}>
        {t(comment ? 'discovery.interviewEdit' : 'discovery.interviewComment')}
        <textarea
          id={fieldId}
          rows={2}
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      {others.length > 0 && (
        <details open={mentions.length > 0 || undefined}>
          <summary>{t('discovery.interviewMention')}</summary>
          {others.map(({ id, name }) => (
            <label htmlFor={`${fieldId}-${id}`} key={id}>
              <input
                id={`${fieldId}-${id}`}
                type="checkbox"
                checked={mentions.includes(id)}
                disabled={busy}
                onChange={() => setMentions(toggle(mentions, id))}
              />{' '}
              {name}
            </label>
          ))}
        </details>
      )}
      {changed && <div role="alert">{t('discovery.interviewCommentChanged')}</div>}
      {failed && <Failure />}
      <div className={styles.row}>
        <button type="submit" disabled={changed || busy || !text.trim()}>
          {t(comment ? 'discovery.interviewSave' : 'discovery.interviewPost')}
        </button>
        {comment && (
          <button type="button" onClick={onClose}>
            {t('discovery.interviewCancel')}
          </button>
        )}
      </div>
    </form>
  );
}
CommentForm.propTypes = {
  answerId: PropTypes.string.isRequired,
  comment: PropTypes.shape({
    id: PropTypes.string,
    revision: PropTypes.number,
    text: PropTypes.string,
    mentionUserIds: PropTypes.arrayOf(PropTypes.string),
  }),
  onClose: PropTypes.func,
};
CommentForm.defaultProps = { comment: null, onClose: () => {} };

const stamp = (record, names) => (
  <div className={styles.row}>
    <strong>{names.get(record.userId) || record.userId}</strong>
    <small>{new Date(record.updatedAt || record.createdAt).toLocaleString()}</small>
  </div>
);

function Discussion({ questionId, promptVersion }) {
  const [t] = useTranslation();
  const { state, run, busy } = useDiscovery();
  const userId = useSelector(selectors.selectCurrentUserId);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [failed, setFailed] = useState(false);
  const { item } = state;
  const active = item.status === 'active';
  const write = active && item.isMember;
  const names = new Map(state.members.map(({ id, name }) => [id, name]));
  const remove = async () => {
    setFailed(false);
    try {
      await run('removeComment', { commentId: removing });
      setRemoving(null);
    } catch {
      setFailed(true);
    }
  };
  const answers = state.answers.filter((answer) => answer.questionId === questionId);
  if (!answers.length) return null;
  return (
    <section>
      <h3>{t('discovery.interviewDiscussion')}</h3>
      {answers.map((answer) => (
        <article key={answer.id} className={styles.answer}>
          {stamp(answer, names)}
          {answer.promptVersion !== promptVersion && (
            <small>
              {t('discovery.interviewEarlier', { prompt: answer.prompt })}{' '}
              {(answer.options || []).join(' · ')}
            </small>
          )}
          <p>{answer.text || answer.alternative || answer.choices?.join(', ')}</p>
          {answer.explanation && <p>{answer.explanation}</p>}
          {answer.fileIds?.map((id) => (
            <FileLink
              key={id}
              id={id}
              name={state.sources.find((source) => source.id === id)?.name || id}
            />
          ))}
          {state.comments
            .filter((comment) => comment.answerId === answer.id)
            .map((comment) => {
              const mine = write && comment.userId === userId;
              return (
                <div className={styles.comment} key={comment.id}>
                  {stamp(comment, names)}
                  {mine && editing === comment.id ? (
                    <CommentForm
                      answerId={answer.id}
                      comment={comment}
                      onClose={() => setEditing(null)}
                    />
                  ) : (
                    <>
                      <p>{comment.text}</p>
                      {comment.mentionUserIds?.map((id) => (
                        <small key={id}>@{names.get(id) || id} </small>
                      ))}
                      <div className={styles.row}>
                        {mine && (
                          <button type="button" onClick={() => setEditing(comment.id)}>
                            {t('discovery.interviewEdit')}
                          </button>
                        )}
                        {(mine || (active && item.isManager)) &&
                          (removing === comment.id ? (
                            <>
                              <span>{t('discovery.interviewConfirm')}</span>
                              <button type="button" disabled={busy} onClick={remove}>
                                {t('discovery.interviewRemove')}
                              </button>
                              <button type="button" onClick={() => setRemoving(null)}>
                                {t('discovery.interviewCancel')}
                              </button>
                              {failed && <Failure />}
                            </>
                          ) : (
                            <button type="button" onClick={() => setRemoving(comment.id)}>
                              {t('discovery.interviewRemove')}
                            </button>
                          ))}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          {write && <CommentForm answerId={answer.id} />}
        </article>
      ))}
    </section>
  );
}
Discussion.propTypes = {
  questionId: PropTypes.string.isRequired,
  promptVersion: PropTypes.number.isRequired,
};

const statuses = {
  open: 'interviewOpen',
  answered: 'interviewAnswered',
  clarification: 'interviewClarification',
  resolved: 'interviewResolved',
};

function Interview() {
  const [t] = useTranslation();
  const { state, pendingDrafts } = useDiscovery();
  const userId = useSelector(selectors.selectCurrentUserId);
  const { item, questions, topics } = state;
  const { queue, byId } = useMemo(() => buildQueue(topics, questions), [topics, questions]);
  const [selected, setSelected] = useState(
    () =>
      Array.from(pendingDrafts.values()).find((entry) => entry.draft)?.draft.content.questionId ||
      new URLSearchParams(window.location.search).get('questionId') ||
      queue[0]?.id,
  );
  const index = Math.max(
    0,
    queue.findIndex(({ id }) => id === selected),
  );
  const question = queue[index];
  const focusOnMove = useRef(false);
  const heading = useRef(null);
  useEffect(() => {
    if (focusOnMove.current && heading.current) heading.current.focus();
    focusOnMove.current = false;
  }, [selected]);
  if (!question) return <p>{t('discovery.interviewEmpty')}</p>;
  return (
    <FocusedQuestion
      key={JSON.stringify([item.id, userId, item.isMember, item.status, question.id])}
      queue={queue}
      byId={byId}
      index={index}
      heading={heading}
      go={(id) => {
        focusOnMove.current = true;
        setSelected(id);
      }}
    />
  );
}

function FocusedQuestion({ queue, byId, index, go, heading }) {
  const [t] = useTranslation();
  const { state, busy, run, upload } = useDiscovery();
  const userId = useSelector(selectors.selectCurrentUserId);
  const { item, topics, answers } = state;
  const question = queue[index];
  const writable = item.isMember && item.status === 'active';
  const fieldId = React.useId();
  const [uploading, setUploading] = useState(false);
  const [files, setFiles] = useState([]);
  const [notice, setNotice] = useState(null);
  const mine = answers.find(
    (answer) =>
      answer.userId === userId &&
      answer.questionId === question.id &&
      answer.promptVersion === question.promptVersion,
  );
  const { draft, change, reload, error, dirty, retry, accept } = useDraft(question, mine, writable);
  const topic = topics.find(({ id }) => id === question.topicId);
  const parents = [];
  for (let parent = byId.get(question.parentId); parent; parent = byId.get(parent.parentId))
    parents.push(parent);
  const content = draft?.content;
  const changed = content && content.promptVersion !== question.promptVersion;
  const external = draft && draft.base !== (mine?.revision ?? 0);
  const multiple = question.type === 'multiple';
  const options = question.type === 'yesNo' ? ['yes', 'no'] : question.options;
  const blocked = busy || uploading || !!dirty;
  const cannotSubmit =
    blocked ||
    changed ||
    external ||
    !!error ||
    !content ||
    !(content.text.trim() || content.alternative.trim() || content.choices.length);
  const skip = useMemo(() => {
    const answered = new Set(
      answers
        .filter(
          (a) => a.userId === userId && a.promptVersion === byId.get(a.questionId)?.promptVersion,
        )
        .map((a) => a.questionId),
    );
    return queue.findIndex((q, i) => i > index && !answered.has(q.id));
  }, [answers, byId, index, queue, userId]);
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
      await run('answer', { ...content, ...(draft.version && { draftVersion: draft.version }) });
      setNotice('interviewSubmitted');
      reload();
    } catch {
      setNotice('interviewFailed');
    }
  };
  let status = 'interviewReady';
  if (!draft) status = 'interviewLoading';
  else if (dirty) status = 'interviewSaving';
  else if (draft.version) status = 'interviewSaved';
  if (uploading) status = 'interviewUploading';
  return (
    <div className={styles.interview}>
      <div className={styles.row}>
        <button type="button" disabled={blocked || !index} onClick={() => go(queue[index - 1].id)}>
          {t('discovery.interviewPrevious')}
        </button>
        <select
          aria-label={t('discovery.interviewJump')}
          disabled={blocked}
          value={question.id}
          onChange={(e) => go(e.target.value)}
        >
          {queue.map((q, i) => (
            <option key={q.id} value={q.id}>
              {i + 1}. {q.prompt}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={blocked || index === queue.length - 1}
          onClick={() => go(queue[index + 1].id)}
        >
          {t('discovery.interviewNext')}
        </button>
      </div>
      <h3>{topic.title}</h3>
      {topic.introduction && <p>{topic.introduction}</p>}
      {parents.reverse().map((parent) => (
        <small key={parent.id}>
          {parent.state === 'obsolete'
            ? t('discovery.interviewRetired', { prompt: parent.prompt })
            : parent.prompt}
        </small>
      ))}
      <div className={styles.row}>
        <small>
          {t('discovery.interviewPosition', { number: index + 1, total: queue.length })}
        </small>
        <strong>{t(`discovery.${statuses[question.state]}`)}</strong>
        {question.needsReview && <strong>{t('discovery.interviewReview')}</strong>}
      </div>
      <h2 tabIndex={-1} ref={heading}>
        {question.prompt}
      </h2>
      {question.reason && <p>{question.reason}</p>}
      {question.conclusion && <p>{question.conclusion.text}</p>}
      {!writable && <p>{t('discovery.interviewReadOnly')}</p>}
      {writable && (
        <>
          <div role={error ? 'alert' : 'status'}>{t(`discovery.${error || status}`)}</div>
          {error && (
            <div className={styles.row}>
              <button type="button" disabled={uploading} onClick={retry}>
                {t('discovery.interviewRetry')}
              </button>
              {draft && (
                <button type="button" disabled={uploading} onClick={reload}>
                  {t('discovery.interviewReload')}
                </button>
              )}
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
            notice && <div role="status">{t(`discovery.${notice}`)}</div>
          )}
          {content && (
            <form onSubmit={submit}>
              {changed && (
                <div role="alert">
                  {t('discovery.interviewChanged')}
                  <p>{content.text || content.choices.join(', ')}</p>
                  <button
                    type="button"
                    onClick={() =>
                      change({
                        promptVersion: question.promptVersion,
                        choices: [],
                        text: question.type === 'text' ? content.text : '',
                        alternative:
                          question.type === 'text'
                            ? content.alternative
                            : content.alternative || content.text,
                      })
                    }
                  >
                    {t('discovery.interviewReuse')}
                  </button>
                </div>
              )}
              {external && !changed && (
                <div role="alert">
                  {t('discovery.interviewAnswerChanged')}{' '}
                  <button type="button" onClick={accept}>
                    {t('discovery.interviewCompared')}
                  </button>
                </div>
              )}
              <fieldset disabled={busy || uploading || changed}>
                <legend>
                  {t(mine ? 'discovery.interviewRevise' : 'discovery.interviewAnswer')}
                </legend>
                {question.type === 'text' ? (
                  <textarea
                    aria-label={t('discovery.interviewAnswer')}
                    rows={4}
                    value={content.text}
                    onChange={(e) => change({ text: e.target.value, alternative: '' })}
                  />
                ) : (
                  <>
                    <small>
                      {t(multiple ? 'discovery.interviewMultiple' : 'discovery.interviewSingle')}
                    </small>
                    {options.map((value, i) => (
                      <label htmlFor={`${fieldId}-${i}`} key={value}>
                        <input
                          id={`${fieldId}-${i}`}
                          type={multiple ? 'checkbox' : 'radio'}
                          name="choice"
                          checked={content.choices.includes(value)}
                          onChange={() =>
                            change({
                              choices: multiple ? toggle(content.choices, value) : [value],
                              alternative: '',
                            })
                          }
                        />
                        {question.type !== 'yesNo'
                          ? value
                          : t(value === 'yes' ? 'discovery.interviewYes' : 'discovery.interviewNo')}
                      </label>
                    ))}
                  </>
                )}
                <label htmlFor={`${fieldId}-Alternative`}>
                  {t('discovery.interviewAlternative')}
                  <textarea
                    id={`${fieldId}-Alternative`}
                    rows={2}
                    value={content.alternative}
                    onChange={(e) => change({ alternative: e.target.value, choices: [], text: '' })}
                  />
                </label>
                <label htmlFor={`${fieldId}-Explain`}>
                  {t('discovery.interviewExplain')}
                  <textarea
                    id={`${fieldId}-Explain`}
                    rows={2}
                    value={content.explanation}
                    onChange={(e) => change({ explanation: e.target.value })}
                  />
                </label>
                <label htmlFor={`${fieldId}-Attach`}>
                  {t('discovery.interviewAttach')}
                  <input id={`${fieldId}-Attach`} type="file" onChange={attach} />
                </label>
                {content.fileIds.map((id) => {
                  const name =
                    [...files, ...state.sources].find((file) => file.id === id)?.name || id;
                  return (
                    <div key={id} className={styles.row}>
                      <FileLink id={id} name={name} />
                      <button
                        type="button"
                        onClick={() => change({ fileIds: toggle(content.fileIds, id) })}
                      >
                        {t('discovery.interviewDetach', { name })}
                      </button>
                    </div>
                  );
                })}
                <small>{t('discovery.interviewSharing')}</small>
                <div className={styles.row}>
                  <button type="submit" className={styles.primary} disabled={cannotSubmit}>
                    {t(mine ? 'discovery.interviewUpdate' : 'discovery.interviewSubmit')}
                  </button>
                </div>
              </fieldset>
            </form>
          )}
          <button type="button" disabled={blocked || skip < 0} onClick={() => go(queue[skip].id)}>
            {t('discovery.interviewSkip')}
          </button>
        </>
      )}
      <Discussion questionId={question.id} promptVersion={question.promptVersion} />
    </div>
  );
}

FocusedQuestion.propTypes = {
  queue: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      promptVersion: PropTypes.number.isRequired,
      parentId: PropTypes.string,
      topicId: PropTypes.string.isRequired,
      type: PropTypes.string.isRequired,
      options: PropTypes.arrayOf(PropTypes.string),
      prompt: PropTypes.string.isRequired,
      state: PropTypes.string.isRequired,
      needsReview: PropTypes.bool,
      reason: PropTypes.string,
      conclusion: PropTypes.shape({ text: PropTypes.string }),
    }),
  ).isRequired,
  byId: PropTypes.instanceOf(Map).isRequired,
  index: PropTypes.number.isRequired,
  go: PropTypes.func.isRequired,
  heading: PropTypes.shape({ current: PropTypes.shape({ focus: PropTypes.func }) }).isRequired,
};

export default Interview;
