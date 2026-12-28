import React, { useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';
import { Icon } from 'semantic-ui-react';

import { useDiscovery } from './useDiscovery';
import {
  buildTree,
  currentAnswers,
  decision,
  destinations,
  isLive,
  positionAt,
  publication,
  questionData,
  reorder,
  replacements,
  visibleRows,
} from './tree';
import styles from './Questions.module.scss';

const types = ['text', 'single', 'multiple', 'yesNo'];
const filters = ['review', 'open', 'answered', 'clarification', 'resolved', 'draft', 'obsolete'];
const key = (value) => `discovery.tree${value[0].toUpperCase()}${value.slice(1)}`;
const toggle = (items, id) =>
  items.includes(id) ? items.filter((item) => item !== id) : [...items, id];
const author = (members, id) => members.find((member) => member.id === id)?.name || id;
const interview = (id, questionId) =>
  `/discoveries/${encodeURIComponent(id)}?tab=interview&questionId=${encodeURIComponent(questionId)}`;

const answerText = (answer, members, t) => (
  <span className={styles.copy}>
    <strong>{author(members, answer.userId)}</strong>
    {' · '}
    {t('discovery.treeReference', { id: answer.id, revision: answer.revision })}
    {answer.prompt && <span>{answer.prompt}</span>}
    {answer.options?.length > 0 && <span>{answer.options.join(' · ')}</span>}
    <span>
      {[answer.text, answer.choices?.join(', '), answer.alternative, answer.explanation]
        .filter(Boolean)
        .join('\n')}
    </span>
    {answer.fileIds?.length > 0 && (
      <span>{t('discovery.treeFiles', { ids: answer.fileIds.join(', ') })}</span>
    )}
  </span>
);

// Load on demand, retaining the exact revision instead of substituting today's answer.
function Versions({ kind, entityId, revision, render }) {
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
        kind,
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
  const initialLoad = useRef(kind === 'question' ? load : null);
  useEffect(() => {
    if (initialLoad.current) {
      initialLoad.current();
      initialLoad.current = null;
    }
  }, []);
  const shown = versions.filter((version) => !revision || version.revision === revision);
  const more = next !== null && !(revision && shown.length);
  return (
    <div className={styles.versions}>
      {shown.map((version) => (
        <div key={`${version.revision}:${version.ordinal}`} className={styles.entry}>
          <div className={styles.meta}>
            {t('discovery.treeRevision', {
              revision: version.revision,
              name: author(members, version.userId),
              channel: version.channel,
              time: new Date(version.createdAt).toLocaleString(),
            })}
          </div>
          {version.record ? render(version.record) : t('discovery.treeUnavailable')}
          {version.reason && version.reason !== version.record?.reason && (
            <div>{version.reason}</div>
          )}
        </div>
      ))}
      {!shown.length && !more && t('discovery.treeUnavailable')}
      {failed && <div role="alert">{t('discovery.treeUnavailable')}</div>}
      {more && (
        <button type="button" disabled={loading} onClick={load}>
          {loading && t('discovery.treeLoading')}
          {!loading && failed && t('discovery.treeRetry')}
          {!loading &&
            !failed &&
            (next || kind === 'question'
              ? t('discovery.treeNext')
              : t('discovery.treeReference', { id: entityId, revision }))}
        </button>
      )}
    </div>
  );
}

Versions.propTypes = {
  kind: PropTypes.string.isRequired,
  entityId: PropTypes.string.isRequired,
  revision: PropTypes.number,
  render: PropTypes.func.isRequired,
};
Versions.defaultProps = { revision: null };

function RecordDetails({ record, historical }) {
  const { t } = useTranslation();
  const {
    state: { item, members, topics, questions },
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
          <div>{record.options?.join(' · ')}</div>
          <div className={styles.meta}>
            {t('discovery.treeLocation', {
              topic: topics.find((topic) => topic.id === topicId)?.title || topicId,
              parent: parentId || t('discovery.treeRoot'),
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
          {replacement && isLive(replacement) ? (
            <a href={interview(item.id, replacementId)}>{replacement.prompt}</a>
          ) : (
            replacement?.prompt || replacementId
          )}
        </div>
      )}
      {conclusion && (
        <div className={styles.conclusion}>
          <strong>{t('discovery.treeConclusion')}</strong>
          <div className={styles.copy}>{conclusion.text}</div>
          {conclusion.reason && conclusion.reason !== reason && <div>{conclusion.reason}</div>}
          {conclusion.evidence.map(({ answerId, revision }) => (
            <Versions
              key={`${answerId}:${revision}`}
              kind="answer"
              entityId={answerId}
              revision={revision}
              render={(answer) => answerText(answer, members, t)}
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
        PropTypes.shape({ answerId: PropTypes.string, revision: PropTypes.number }),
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
};
RecordDetails.defaultProps = { historical: false };

function QuestionTree() {
  const { t } = useTranslation();
  const { state, run, busy } = useDiscovery();
  const { item, members, topics, questions, answers } = state;
  const { sections, byId, children, roots } = useMemo(
    () => buildTree(topics, questions),
    [topics, questions],
  );
  const [selected, setSelected] = useState([]);
  useEffect(() => {
    setSelected([]);
  }, [item.revision]);
  const [expanded, setExpanded] = useState([]);
  const [filter, setFilter] = useState('');
  const [editor, setEditor] = useState(null);
  const [error, setError] = useState('');
  const [type, setType] = useState('text');
  const [target, setTarget] = useState('');
  const [transition, setTransition] = useState('');
  const [branch, setBranch] = useState(false);
  const dialog = useRef(null);
  const active = item.isMember && item.status === 'active';
  const editable = active || (item.isMember && item.status === 'draft');
  const { questionIds, missing } = publication(sections, selected);
  const stale = editor && editor.revision !== item.revision;

  useEffect(() => {
    if (editor) dialog.current.showModal();
  }, [editor]);

  const open = (mode, record) => {
    setError('');
    setEditor({ mode, record, revision: item.revision });
    setTarget(record.topicId);
    setType(record.type || 'text');
    setTransition('');
    setBranch(false);
  };

  const execute = async (action, data) => {
    setError('');
    try {
      await run(action, data);
      if (action === 'publish') setSelected([]);
      if (editor) dialog.current?.close();
    } catch {
      setError(t('discovery.treeFailed'));
    }
  };

  const submit = (event) => {
    event.preventDefault();
    if (busy || stale || !editable) return;
    const { record, mode } = editor;
    const form = new FormData(event.currentTarget);
    if (
      ['title', 'prompt', 'reason', 'conclusion'].some(
        (field) => form.has(field) && !form.get(field).trim(),
      )
    ) {
      setError(t('discovery.treeRequired'));
      return;
    }
    if (mode === 'topic') {
      execute('saveTopic', {
        ...(record.id ? { id: record.id } : {}),
        title: form.get('title').trim(),
        introduction: form.get('introduction').trim(),
        position: record.position,
      });
    } else if (mode === 'question') {
      const data = questionData(form, record);
      if (data) execute('saveQuestion', data);
      else setError(t('discovery.treeInvalidOptions'));
    } else if (mode === 'move') {
      const parentId = form.get('parentId') || null;
      const siblings = parentId ? children.get(parentId) : roots.get(target);
      execute('moveQuestion', {
        questionId: record.id,
        topicId: target,
        parentId,
        position: positionAt(siblings.filter((q) => q.id !== record.id)),
      });
    } else if (mode === 'decide' && active) {
      const data = decision(form, record.id, currentAnswers(answers, record));
      if (data) execute('transition', data);
      else setError(t('discovery.treePick'));
    }
  };

  const decisionFields = (q) => {
    const responses = currentAnswers(answers, q);
    return (
      <>
        <label htmlFor="tree-state">
          {t('discovery.treeAction')}
          <select
            id="tree-state"
            required
            name="state"
            value={transition}
            onChange={(e) => setTransition(e.target.value)}
          >
            <option value="" disabled>
              —
            </option>
            {responses.length > 0 && (
              <option value="resolved">
                {t(q.conclusion ? 'discovery.treeReaffirm' : 'discovery.treeResolve')}
              </option>
            )}
            <option value="clarification">{t('discovery.treeClarify')}</option>
            {['resolved', 'clarification'].includes(q.state) && (
              <option value="open">{t('discovery.treeReopen')}</option>
            )}
            <option value="obsolete">{t('discovery.treeRetire')}</option>
          </select>
        </label>
        {transition === 'resolved' && (
          <>
            <label htmlFor="tree-conclusion">
              {t('discovery.treeConclusion')}
              <textarea
                id="tree-conclusion"
                required
                name="conclusion"
                defaultValue={q.conclusion?.text}
              />
            </label>
            <fieldset>
              <legend>{t('discovery.treeEvidence')}</legend>
              {responses.map((answer) => (
                <label
                  htmlFor={`tree-evidence-${answer.id}`}
                  key={answer.id}
                  className={styles.check}
                >
                  <input
                    id={`tree-evidence-${answer.id}`}
                    type="checkbox"
                    name="evidence"
                    value={answer.id}
                    defaultChecked={q.conclusion?.evidence.some(
                      (ref) => ref.answerId === answer.id && ref.revision === answer.revision,
                    )}
                  />
                  {answerText(answer, members, t)}
                </label>
              ))}
            </fieldset>
          </>
        )}
        {transition === 'clarification' && (
          <fieldset>
            <legend>{t('discovery.treeMention')}</legend>
            {members.map(({ id, name }) => (
              <label htmlFor={`tree-mention-${id}`} className={styles.check} key={id}>
                <input id={`tree-mention-${id}`} name="mention" type="checkbox" value={id} />
                {name}
              </label>
            ))}
          </fieldset>
        )}
        {transition === 'obsolete' && (
          <>
            <label htmlFor="tree-replacement">
              {t('discovery.treeReplacement')}
              <select id="tree-replacement" name="replacementId">
                <option value="">{t('discovery.treeNone')}</option>
                {replacements(sections, q, branch).map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.prompt}
                  </option>
                ))}
              </select>
            </label>
            {children.get(q.id)?.length > 0 && (
              <label htmlFor="tree-branch" className={styles.check}>
                <input
                  id="tree-branch"
                  name="branch"
                  type="checkbox"
                  checked={branch}
                  onChange={(event) => setBranch(event.target.checked)}
                />
                {t('discovery.treeBranch')}
              </label>
            )}
          </>
        )}
        <label htmlFor="tree-reason">
          {t('discovery.treeReason')}
          <textarea id="tree-reason" required name="reason" />
        </label>
      </>
    );
  };

  const fields = ({ mode, record }) => {
    if (mode === 'topic')
      return (
        <>
          <label htmlFor="tree-title">
            {t('discovery.treeTitle')}
            <input id="tree-title" name="title" required defaultValue={record.title} />
          </label>
          <label htmlFor="tree-intro">
            {t('discovery.treeIntroduction')}
            <textarea id="tree-intro" name="introduction" defaultValue={record.introduction} />
          </label>
        </>
      );
    if (mode === 'move') {
      const section = sections.find(({ topic }) => topic.id === target);
      return (
        <>
          <label htmlFor="tree-topic">
            {t('discovery.treeTopic')}
            <select id="tree-topic" value={target} onChange={(e) => setTarget(e.target.value)}>
              {sections.map(({ topic }) => (
                <option key={topic.id} value={topic.id}>
                  {topic.title}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="tree-parent">
            {t('discovery.treeParent')}
            <select
              id="tree-parent"
              key={target}
              name="parentId"
              defaultValue={target === record.topicId ? record.parentId || '' : ''}
            >
              <option value="">{t('discovery.treeRoot')}</option>
              {destinations(section?.rows || [], record).map(({ q, depth }) => (
                <option key={q.id} value={q.id}>
                  {t('discovery.treeLevel', { level: depth + 1 })} · {q.prompt}
                </option>
              ))}
            </select>
          </label>
        </>
      );
    }
    if (mode === 'decide') return decisionFields(record);
    return (
      <>
        <label htmlFor="tree-prompt">
          {t('discovery.treePrompt')}
          <textarea id="tree-prompt" name="prompt" required defaultValue={record.prompt} />
        </label>
        <label htmlFor="tree-type">
          {t('discovery.treeType')}
          <select id="tree-type" name="type" value={type} onChange={(e) => setType(e.target.value)}>
            {types.map((value) => (
              <option key={value} value={value}>
                {t(key(value))}
              </option>
            ))}
          </select>
        </label>
        {['single', 'multiple'].includes(type) && (
          <label htmlFor="tree-options">
            {t('discovery.treeOptions')}
            <textarea
              id="tree-options"
              name="options"
              required
              defaultValue={record.options?.join('\n')}
            />
          </label>
        )}
        {record.id && isLive(record) && (
          <label htmlFor="tree-reopen" className={styles.check}>
            <input id="tree-reopen" type="checkbox" required />
            {t('discovery.treeConfirmEdit')}
          </label>
        )}
      </>
    );
  };

  const arrows = (siblings, index, name) => (
    <>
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
              await execute(...reorder(siblings, index, offset));
              requestAnimationFrame(() => {
                if (document.activeElement === document.body) button.focus();
                if (document.activeElement === button) button.scrollIntoView({ block: 'nearest' });
              });
            }}
          >
            <Icon name={offset < 0 ? 'arrow up' : 'arrow down'} fitted />
          </button>
        );
      })}
    </>
  );

  const add = (topicId, parentId = null) => (
    <button
      type="button"
      disabled={busy}
      onClick={() =>
        open('question', {
          topicId,
          parentId,
          position: positionAt(parentId ? children.get(parentId) : roots.get(topicId)),
        })
      }
    >
      <Icon name="plus" />
      {t(parentId ? 'discovery.treeFollow' : 'discovery.treeAdd')}
    </button>
  );

  const row = ({ q, depth, siblings, index, start, end }) => {
    const obsolete = q.state === 'obsolete';
    const draft = q.state === 'draft';
    const collapsed = obsolete && !filter && !expanded.includes(q.id);
    const parent = byId.get(q.parentId);
    return (
      <li key={q.id} className={styles.row} style={{ '--level': Math.min(depth, 6) }}>
        {parent && (filter || depth >= 6) && (
          <div className={styles.meta}>{t('discovery.treeUnder', { prompt: parent.prompt })}</div>
        )}
        <div className={styles.bar}>
          <span className={styles.badge}>{t(key(q.state))}</span>
          {isLive(q) && q.needsReview && (
            <span className={styles.review}>{t('discovery.treeReview')}</span>
          )}
          <span className={styles.meta}>
            {t(key(q.type))} · {t('discovery.treeLevel', { level: depth + 1 })} ·{' '}
            {t('discovery.treeVersion', { version: q.promptVersion })}
          </span>
          {active && draft && (
            <label htmlFor={`tree-publish-${q.id}`} className={styles.check}>
              <input
                id={`tree-publish-${q.id}`}
                type="checkbox"
                disabled={busy}
                checked={selected.includes(q.id)}
                onChange={() => setSelected(toggle(selected, q.id))}
              />
              {t('discovery.treeSelect')}
            </label>
          )}
        </div>
        <strong className={styles.copy}>{q.prompt}</strong>
        {q.options?.length > 0 && <div className={styles.meta}>{q.options.join(' · ')}</div>}
        {!collapsed && <RecordDetails record={q} />}
        <div className={styles.bar}>
          {obsolete && !filter && (
            <button
              type="button"
              aria-expanded={!collapsed}
              onClick={() => setExpanded(toggle(expanded, q.id))}
            >
              {collapsed
                ? t('discovery.treeExpand', { size: end - start - 1 })
                : t('discovery.treeCollapse')}
            </button>
          )}
          {isLive(q) && <a href={interview(item.id, q.id)}>{t('discovery.treeInterview')}</a>}
          {active && isLive(q) && (
            <button type="button" disabled={busy} onClick={() => open('decide', q)}>
              {t('discovery.treeDecide')}
            </button>
          )}
          {editable && !obsolete && (
            <>
              {add(q.topicId, q.id)}
              <button type="button" disabled={busy} onClick={() => open('question', q)}>
                {t('discovery.treeEdit')}
              </button>
              <button type="button" disabled={busy} onClick={() => open('move', q)}>
                {t('discovery.treeMove')}
              </button>
              {!filter && arrows(siblings, index, q.prompt)}
            </>
          )}
          <button type="button" onClick={() => open('history', q)}>
            {t('discovery.treeHistory')}
          </button>
        </div>
      </li>
    );
  };

  const groups = sections
    .map((section, index) => ({
      ...section,
      index,
      visible: visibleRows(section.rows, expanded, filter),
    }))
    .filter(({ visible }) => !filter || visible.length);
  const orderedTopics = sections.map(({ topic }) => topic);
  const history = editor?.mode === 'history';
  return (
    <section className={styles.tree}>
      <div className={styles.bar}>
        <label htmlFor="tree-filter">
          {t('discovery.treeFilter')}
          <select id="tree-filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">{t('discovery.treeAll')}</option>
            {filters.map((value) => (
              <option key={value} value={value}>
                {t(key(value))}
              </option>
            ))}
          </select>
        </label>
        {editable && !filter && (
          <button
            type="button"
            disabled={busy}
            onClick={() => open('topic', { position: positionAt(orderedTopics) })}
          >
            <Icon name="plus" />
            {t('discovery.treeNewTopic')}
          </button>
        )}
        {active && (
          <button
            type="button"
            className={styles.primary}
            disabled={busy || missing || !questionIds.length}
            onClick={() => execute('publish', { questionIds })}
          >
            {t('discovery.treePublish', { size: questionIds.length })}
          </button>
        )}
      </div>
      {editable && (
        <p className={styles.meta}>
          {t('discovery.treeShared')} {!active && t('discovery.treePreparation')}
        </p>
      )}
      {missing && <p role="status">{t('discovery.treeMissing')}</p>}
      {!editor && error && <p role="alert">{error}</p>}
      {!groups.length && <p>{t(filter ? 'discovery.treeNoMatches' : 'discovery.treeEmpty')}</p>}
      {groups.map(({ topic, index, resolved, total, visible }) => (
        <section key={topic.id} className={styles.topic}>
          <div className={styles.bar}>
            <h3>{topic.title}</h3>
            <span className={styles.meta}>{t('discovery.treeProgress', { resolved, total })}</span>
            {editable && !filter && (
              <>
                {add(topic.id)}
                <button type="button" disabled={busy} onClick={() => open('topic', topic)}>
                  {t('discovery.treeEditTopic')}
                </button>
                {arrows(orderedTopics, index, topic.title)}
              </>
            )}
          </div>
          {topic.introduction && <p className={styles.copy}>{topic.introduction}</p>}
          <ul>{visible.map(row)}</ul>
        </section>
      ))}
      {editor && (
        <dialog
          ref={dialog}
          aria-labelledby="question-editor-title"
          onClose={() => {
            setEditor(null);
            setError('');
          }}
        >
          <h3 id="question-editor-title">
            {t(key(editor.mode === 'question' ? 'prompt' : editor.mode))}
          </h3>
          {editor.record.prompt && editor.mode !== 'question' && <p>{editor.record.prompt}</p>}
          {history && (
            <Versions
              kind="question"
              entityId={editor.record.id}
              render={(record) => <RecordDetails record={record} historical />}
            />
          )}
          {!history && editable && (
            <form onSubmit={submit}>
              {fields(editor)}
              {error && <p role="alert">{error}</p>}
              {stale && <p role="alert">{t('discovery.treeStale')}</p>}
              <button className={styles.primary} type="submit" disabled={busy || stale}>
                {t('discovery.treeSave')}
              </button>
            </form>
          )}
          <button type="button" onClick={() => dialog.current.close()}>
            {t('discovery.treeClose')}
          </button>
        </dialog>
      )}
    </section>
  );
}

export default function Questions() {
  const {
    state: { item },
  } = useDiscovery();
  return <QuestionTree key={item.id} />;
}
