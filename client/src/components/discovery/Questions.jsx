import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, Check, Ellipsis, ListFilter, Plus, Reply, X } from 'lucide-react';

import { useDiscovery } from './useDiscovery';
import useLeaveGuard from './useLeaveGuard';
import { currentAnswers, isLive, positionAt, reorder } from './tree';
import { answerBody, key, matchesPin, pinnedDecision, reviewQueues, stalePins } from './review';
import { AnswerFiles, QuestionHistory, RecordDetails } from './ReviewHistory';
import ParticipantAvatar from './ParticipantAvatar';
import ReviewEditor from './ReviewEditor';
import ResponseCoverage from './ResponseCoverage';
import styles from './Questions.module.scss';

const workspaceType = PropTypes.shape({
  selected: PropTypes.shape({
    id: PropTypes.string,
    needsReview: PropTypes.bool,
    state: PropTypes.string,
    revision: PropTypes.number,
    topicId: PropTypes.string,
    prompt: PropTypes.string,
    promptVersion: PropTypes.number,
    type: PropTypes.string,
    options: PropTypes.arrayOf(PropTypes.string),
    conclusion: PropTypes.shape({ text: PropTypes.string }),
  }),
  tree: PropTypes.shape({
    sections: PropTypes.arrayOf(PropTypes.shape({})),
    children: PropTypes.instanceOf(Map),
    roots: PropTypes.instanceOf(Map),
    byId: PropTypes.instanceOf(Map),
  }).isRequired,
  setDeferReview: PropTypes.func.isRequired,
  navigate: PropTypes.func.isRequired,
});

const defaultQueue = (q) => {
  if (!q || !isLive(q)) return 'all';
  if (q.needsReview) return 'review';
  return q.state === 'resolved' ? 'all' : 'outstanding';
};

// Match the workspace guard for local changes that do not enter the router.
// eslint-disable-next-line no-alert
const confirmDiscard = (t) => window.confirm(t('discovery.treeDiscard'));

function Review({ workspace, filter, setFilter }) {
  const { t } = useTranslation();
  const { state, run, busy, refresh, pendingDrafts } = useDiscovery();
  const { item, members, answers, readGeneration } = state;
  const {
    selected: q,
    setDeferReview,
    navigate,
    tree: { sections, children, roots },
  } = workspace;
  const queues = useMemo(() => reviewQueues(sections), [sections]);

  const queueName = filter || defaultQueue(q);
  const queue = queues[queueName];
  const queueIndex = queue.findIndex((entry) => entry.id === q?.id);
  const next = queue[queueIndex + 1] || queue[0];
  // The account-scoped session outlives a failed authorization read or socket disconnect.
  // Recover local input only, never cached evidence or permission to replay a preview.
  const active = item.isMember && item.status === 'active';
  const [saved] = useState(() => {
    const draft = pendingDrafts?.get('review');
    return active && q && isLive(q) && draft?.questionId === q.id ? draft : null;
  });
  const [editor, setEditor] = useState(() =>
    saved?.clarification ? { mode: 'clarify', recovered: true } : null,
  );
  const [error, setError] = useState('');
  const [target, setTarget] = useState('');
  const [dirty, setDirty] = useState(!!saved?.clarification);
  const [pins, setPins] = useState(saved?.pins || []);
  const [writing, setWriting] = useState(saved?.writing || false);
  const [text, setText] = useState(saved?.text || '');
  const [reason, setReason] = useState(saved?.reason || '');
  const [baseline, setBaseline] = useState(saved?.baseline ?? q?.revision);
  const dialog = useRef(null);
  const conclusion = useRef(null);
  useEffect(() => {
    if (writing) conclusion.current?.focus();
  }, [writing]);
  const opener = useRef(null);
  const editable = active || (item.isMember && item.status === 'draft');
  const live = q && isLive(q);
  const canDecide = live && active;
  const responses = q ? currentAnswers(answers, q) : [];
  const invalid = stalePins(pins, responses);
  const pending = writing || pins.length > 0;
  const changed = pending && q?.revision !== baseline;
  const orderedTopics = sections.map(({ topic }) => topic);
  const topic = orderedTopics.find((entry) => entry.id === target);
  const mode = editor?.mode;
  const editingEmpty = !q && !!mode;
  const [clarification, setClarification] = useState(saved?.clarification || '');
  useLayoutEffect(() => {
    if (!pendingDrafts) return;
    if (canDecide && (pending || clarification)) {
      pendingDrafts.set('review', {
        questionId: q.id,
        baseline,
        pins,
        writing,
        text,
        reason,
        clarification,
      });
    } else pendingDrafts.delete('review');
  }, [
    pendingDrafts,
    canDecide,
    pending,
    q?.id,
    baseline,
    pins,
    writing,
    text,
    reason,
    clarification,
  ]);
  useLayoutEffect(() => {
    if (!editingEmpty) return undefined;
    setDeferReview(true);
    return () => setDeferReview(false);
  }, [editingEmpty, setDeferReview]);
  const row =
    q &&
    sections
      .find((section) => section.topic.id === q.topicId)
      ?.rows.find((entry) => entry.q.id === q.id);

  const clearDecision = () => {
    setPins([]);
    setText('');
    setReason('');
    setWriting(false);
    setError('');
  };
  const clearEditor = () => {
    setEditor(null);
    setClarification('');
    setDirty(false);
    setError('');
  };
  useLeaveGuard({
    busy,
    dirty: dirty || pending,
    onDiscard: () => {
      pendingDrafts?.delete('review');
      clearEditor();
      clearDecision();
    },
  });
  useEffect(() => {
    if (!pending) setBaseline(q?.revision);
  }, [pending, q?.revision]);
  useEffect(() => {
    if (mode) {
      if (!dialog.current.open) dialog.current.showModal();
      dialog.current.querySelector('h3').focus();
    }
  }, [mode]);
  const close = () => {
    if (busy || (dirty && !confirmDiscard(t))) return;
    dialog.current?.close();
    clearEditor();
    opener.current?.focus();
  };
  const open = (action, record = {}) => {
    if (!editor) opener.current = document.activeElement;
    setError('');
    setTarget(record.topicId || q?.topicId || orderedTopics[0]?.id || '');
    setEditor({
      mode: action,
      record,
      revision: item.revision,
      eligibilityToken: state.eligibilityToken,
    });
  };
  const execute = async (action, data, stay = false) => {
    setError('');
    try {
      await run(action, data);
      if (editor && !stay) {
        dialog.current?.close();
        clearEditor();
        opener.current?.focus();
      }
      if (action === 'transition') {
        pendingDrafts?.delete('review');
        clearDecision();
      }
    } catch (err) {
      if (err?.status === 401 || err?.code === 'E_UNAUTHORIZED') return;
      if (['publish', 'setRespondents'].includes(action) || data.clarificationUserIds) {
        setEditor((current) => current && { ...current, invalidated: true });
        // run already refreshes conflicts. Reconcile uncertain delivery before another preview.
        if (![403, 404, 409].includes(err?.status)) await refresh();
        return;
      }
      setError(t('discovery.treeFailed'));
    }
  };
  const resolve = (event) => {
    event.preventDefault();
    if (!canDecide || busy || changed) return;
    const data = pinnedDecision(new FormData(event.currentTarget), q.id, responses, pins);
    if (!data)
      setError(t(!reason.trim() || !text.trim() ? 'discovery.treeRequired' : 'discovery.treePick'));
    else execute('transition', data);
  };
  const arrows = (siblings, index, name) => (
    <div className={styles.reorder}>
      {[-1, 1].map((offset) => {
        const label = t(offset < 0 ? 'discovery.treeUp' : 'discovery.treeDown', { name });
        return (
          <button
            key={offset}
            type="button"
            title={label}
            aria-label={label}
            aria-disabled={busy || !siblings[index + offset]}
            onClick={async (event) => {
              if (busy || !siblings[index + offset]) return;
              const button = event.currentTarget;
              await execute(...reorder(siblings, index, offset), true);
              requestAnimationFrame(() => {
                if (document.activeElement === document.body) button.focus();
                if (document.activeElement === button) button.scrollIntoView({ block: 'nearest' });
              });
            }}
          >
            {offset < 0 ? (
              <ArrowUp size={18} strokeWidth={1.75} />
            ) : (
              <ArrowDown size={18} strokeWidth={1.75} />
            )}
          </button>
        );
      })}
    </div>
  );

  const add = (parentId = null) => {
    const topicId = parentId ? q.topicId : target;
    return (
      <button
        type="button"
        onClick={() =>
          open('question', {
            topicId,
            parentId,
            position: positionAt(parentId ? children.get(parentId) : roots.get(topicId)),
          })
        }
      >
        {t(parentId ? 'discovery.treeFollow' : 'discovery.treeAdd')}
      </button>
    );
  };
  const queueLabel = (name) =>
    t('discovery.treeCount', { name: t(key(name)), size: queues[name].length });
  const topicPicker = orderedTopics.length > 0 && (
    <label htmlFor="review-topic">
      {t('discovery.treeTopic')}
      <select id="review-topic" value={target} onChange={(event) => setTarget(event.target.value)}>
        {orderedTopics.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.title}
          </option>
        ))}
      </select>
    </label>
  );
  const menu = () => {
    if (editor.recovered)
      return (
        <>
          <p role="alert">{t('discovery.directRecheck')}</p>
          <label htmlFor="action-reason">
            {t('discovery.treeReason')}
            <textarea id="action-reason" readOnly value={clarification} />
          </label>
        </>
      );
    if (mode === 'filter')
      return (
        <div className={styles.menu}>
          {Object.keys(queues).map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={name === queueName}
              onClick={() => {
                const first = queues[name][0];
                close();
                setFilter(name);
                if (first && !queues[name].some((entry) => entry.id === q?.id))
                  navigate('questions', first.id);
              }}
            >
              {queueLabel(name)}
            </button>
          ))}
        </div>
      );
    if (mode === 'create')
      return (
        <div className={styles.menu}>
          {q && q.state !== 'obsolete' && add(q.id)}
          {topicPicker}
          {topic && add()}
          <button
            type="button"
            onClick={() => open('topic', { position: positionAt(orderedTopics) })}
          >
            {t('discovery.treeNewTopic')}
          </button>
          {queues.draft.length > 0 && (
            <button type="button" onClick={() => open('publish')}>
              {active
                ? t('discovery.treePublishDrafts', { size: queues.draft.length })
                : queueLabel('draft')}
            </button>
          )}
        </div>
      );
    if (mode === 'actions')
      return (
        <div className={styles.menu}>
          {q && (
            <>
              {live && (
                <button type="button" onClick={() => navigate('interview', q.id)}>
                  {t('discovery.treeInterview')}
                </button>
              )}
              <button type="button" onClick={() => open('history', q)}>
                {t('discovery.treeHistory')}
              </button>
              {canDecide && (
                <>
                  {pending && <p>{t('discovery.treePending')}</p>}
                  <button type="button" disabled={pending} onClick={() => open('clarify', q)}>
                    {t('discovery.treeClarify')}
                  </button>
                  {['resolved', 'clarification'].includes(q.state) && (
                    <button type="button" disabled={pending} onClick={() => open('reopen', q)}>
                      {t('discovery.treeReopen')}
                    </button>
                  )}
                </>
              )}
              {editable && q.state !== 'obsolete' && (
                <>
                  <button type="button" onClick={() => open('question', q)}>
                    {t('discovery.treeEdit')}
                  </button>
                  {(q.state === 'draft' || (active && q.state !== 'resolved')) && (
                    <button type="button" onClick={() => open('respondents', q)}>
                      {t('discovery.directChange')}
                    </button>
                  )}
                  <button type="button" onClick={() => open('move', q)}>
                    {t('discovery.treeMove')}
                  </button>
                  {row && (
                    <div className={styles.bar}>
                      {t('discovery.treeOrder', {
                        index: row.index + 1,
                        size: row.siblings.length,
                      })}
                      {arrows(row.siblings, row.index, q.prompt)}
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {editable && topic && (
            <div className={styles.entry}>
              {topicPicker}
              <button type="button" onClick={() => open('topic', topic)}>
                {t('discovery.treeEditTopic')}
              </button>
              <div className={styles.bar}>
                {t('discovery.treeOrder', {
                  index: orderedTopics.indexOf(topic) + 1,
                  size: orderedTopics.length,
                })}
                {arrows(orderedTopics, orderedTopics.indexOf(topic), topic.title)}
              </div>
            </div>
          )}
          {canDecide && (
            <button
              className={styles.danger}
              type="button"
              disabled={pending}
              onClick={() => open('retire', q)}
            >
              {t('discovery.treeRetire')}
            </button>
          )}
        </div>
      );
    return <QuestionHistory key={readGeneration} entityId={q.id} navigate={navigate} />;
  };
  const title =
    mode === 'respondents'
      ? t('discovery.directChange')
      : mode && t(key({ question: 'prompt', publish: 'draft' }[mode] || mode));
  const pin = (answer) => {
    const remaining = pins.filter((ref) => ref.answerId !== answer.id);
    setPins(
      pins.some((ref) => matchesPin(answer, ref))
        ? remaining
        : [...remaining, { answerId: answer.id, revision: answer.revision }],
    );
    setError('');
  };
  const start = () => {
    setWriting(true);
    setText(q.conclusion?.text || '');
  };
  return (
    <section className={styles.tree}>
      <div className={styles.bar}>
        <button type="button" className={styles.filter} onClick={() => open('filter')}>
          <ListFilter size={18} strokeWidth={1.75} />
          {queueLabel(queueName)}
        </button>
        <div className={styles.tools}>
          {editable && (
            <button
              type="button"
              aria-label={t('discovery.treeCreate')}
              title={t('discovery.treeCreate')}
              onClick={() => open('create')}
            >
              <Plus size={18} strokeWidth={1.75} />
            </button>
          )}
          {(q || (editable && orderedTopics.length > 0)) && (
            <button
              type="button"
              aria-label={t('discovery.treeActions')}
              title={t('discovery.treeActions')}
              onClick={() => open('actions')}
            >
              <Ellipsis size={18} strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>
      {!orderedTopics.length && <p>{t('discovery.treeEmpty')}</p>}
      {orderedTopics.length > 0 && !queue.length && (
        <p role="status">{t('discovery.treeNoMatches')}</p>
      )}
      {q && queue.length > 0 && queueIndex === -1 && (
        <p role="status">{t('discovery.treeOutside')}</p>
      )}
      {!q && editable && (
        <button
          type="button"
          className={styles.primary}
          onClick={() =>
            orderedTopics.length ? open('create') : open('topic', { position: positionAt([]) })
          }
        >
          {t(orderedTopics.length ? 'discovery.treeAdd' : 'discovery.treeNewTopic')}
        </button>
      )}
      {((!queues.outstanding.length && !queues.resolved.length) || q?.state === 'draft') &&
        editable && (
          <>
            <p>
              {t('discovery.treeShared')} {!active && t('discovery.treePreparation')}
            </p>
            {active && queues.draft.length > 0 && (
              <button type="button" className={styles.primary} onClick={() => open('publish')}>
                {t('discovery.treePublication')}
              </button>
            )}
          </>
        )}
      {q && (
        <>
          <div className={styles.entry}>
            <div className={styles.bar}>
              <h3>{t(live ? 'discovery.treeResponses' : key(q.state))}</h3>
              {canDecide && responses.length > 0 && (
                <span className={styles.meta}>{t('discovery.treeCite')}</span>
              )}
            </div>
            <div className={styles.meta}>
              {live && t(key(q.state))}{' '}
              {live && q.needsReview && (
                <span className={styles.review}>{t('discovery.treeReview')}</span>
              )}{' '}
              {t(key(q.type))} · {t('discovery.treeVersion', { version: q.promptVersion })}
            </div>
            {q.options?.length > 0 && <div>{q.options.join(' · ')}</div>}
            <ResponseCoverage question={q} />
            <RecordDetails record={q} navigate={navigate} />
          </div>
          <form onSubmit={resolve}>
            {live && !responses.length && (
              <p className={styles.meta}>{t('discovery.treeNoAnswers')}</p>
            )}
            {responses.map((answer) => {
              const member = members.find(({ id }) => id === answer.userId);
              const name = member?.name || t('discovery.treeUnknown');
              const revision = t('discovery.treeReference', {
                revision: answer.revision,
              });
              return (
                <article className={styles.entry} key={answer.id}>
                  <div className={styles.bar}>
                    <label className={styles.check} htmlFor={`cite-${answer.id}`}>
                      {canDecide && (
                        <input
                          id={`cite-${answer.id}`}
                          type="checkbox"
                          name="evidence"
                          value={answer.id}
                          checked={pins.some((ref) => matchesPin(answer, ref))}
                          onChange={() => pin(answer)}
                          disabled={busy}
                        />
                      )}
                      <ParticipantAvatar member={member} />
                      <strong>{name}</strong>
                    </label>
                    <span className={styles.meta}>
                      {revision} {answer.updatedAt && new Date(answer.updatedAt).toLocaleString()}
                    </span>
                  </div>
                  <div className={styles.copy}>{answerBody(answer, t)}</div>
                  <AnswerFiles ids={answer.fileIds} />
                  {canDecide && (
                    <button
                      type="button"
                      className={styles.reply}
                      onClick={() => open('reply', answer)}
                    >
                      <Reply size={18} strokeWidth={1.75} />
                      {t('discovery.treeReply')}
                    </button>
                  )}
                </article>
              );
            })}
            {pins.length > 100 && <p role="alert">{t('discovery.treeEvidenceLimit')}</p>}
            {invalid.length > 0 && (
              <p role="alert">
                {t('discovery.treeEvidenceChanged')}{' '}
                <button
                  type="button"
                  onClick={() => setPins(pins.filter((ref) => !invalid.includes(ref)))}
                >
                  {t('discovery.treeRemoveChanged')}
                </button>
              </p>
            )}
            {changed && (
              <p role="alert">
                {t('discovery.treeChanged')}{' '}
                {canDecide && (
                  <button type="button" onClick={() => setBaseline(q.revision)}>
                    {t('discovery.treeReviewed')}
                  </button>
                )}
              </p>
            )}
            {writing && (
              <div className={styles.entry}>
                <input type="hidden" name="state" value="resolved" />
                <label htmlFor="conclusion">
                  {t('discovery.treeConclusion')}
                  <textarea
                    ref={conclusion}
                    id="conclusion"
                    disabled={busy}
                    name="conclusion"
                    required
                    maxLength={50000}
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                  />
                </label>
                <label htmlFor="reason">
                  {t('discovery.treeReason')}
                  <textarea
                    id="reason"
                    disabled={busy}
                    name="reason"
                    required
                    maxLength={10000}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
              </div>
            )}
            {!editor && error && <p role="alert">{error}</p>}
            <div className={writing ? styles.bar : `${styles.bar} ${styles.decisions}`}>
              {next && next.id !== q.id && (
                <button type="button" onClick={() => navigate('questions', next.id)}>
                  {t('discovery.treeQueueNext')}
                </button>
              )}
              {writing && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (confirmDiscard(t)) clearDecision();
                  }}
                >
                  {t('discovery.treeCancel')}
                </button>
              )}
              {canDecide &&
                responses.length > 0 &&
                (writing ? (
                  <button
                    type="submit"
                    className={styles.primary}
                    disabled={busy || changed || pins.length > 100 || invalid.length > 0}
                  >
                    {t('discovery.treeSaveDecision')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.primary}
                    key="start"
                    disabled={busy}
                    onClick={start}
                  >
                    <Check size={18} strokeWidth={1.75} />
                    {t(q.conclusion ? 'discovery.treeReaffirm' : 'discovery.treeResolve')}
                  </button>
                ))}
            </div>
          </form>
        </>
      )}
      {editor && (
        <dialog
          ref={dialog}
          aria-labelledby="review-title"
          onInput={({ target: field }) => {
            if (mode === 'clarify' && field.name === 'reason') setClarification(field.value);
          }}
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
        >
          <div className={styles.dialogHeader}>
            <h3 id="review-title" tabIndex={-1}>
              {title}
            </h3>
            <button
              type="button"
              disabled={busy}
              aria-label={t('discovery.treeClose')}
              title={t('discovery.treeClose')}
              onClick={close}
            >
              <X size={20} aria-hidden />
            </button>
          </div>
          <div key={mode} className={styles.dialogBody}>
            {editor.recovered || ['filter', 'actions', 'create', 'history'].includes(mode) ? (
              menu()
            ) : (
              <ReviewEditor
                editor={editor}
                tree={workspace.tree}
                drafts={queues.draft}
                execute={execute}
                setError={setError}
                onDirty={() => setDirty(true)}
              />
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </dialog>
      )}
    </section>
  );
}
Review.propTypes = {
  workspace: workspaceType.isRequired,
  filter: PropTypes.string.isRequired,
  setFilter: PropTypes.func.isRequired,
};
export default function Questions({ workspace }) {
  const {
    state: { item },
  } = useDiscovery();
  const [filter, setFilter] = useState('');
  return (
    <Review
      key={`${item.id}:${item.isMember}:${['active', 'draft'].includes(item.status)}:${workspace.selected?.id}`}
      workspace={workspace}
      filter={filter}
      setFilter={setFilter}
    />
  );
}
Questions.propTypes = { workspace: workspaceType.isRequired };
