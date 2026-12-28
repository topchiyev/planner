import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';
import { Button, Form } from 'semantic-ui-react';
import { MarkdownEditorView, useMarkdownEditor } from '@gravity-ui/markdown-editor';
import MarkdownIt from 'markdown-it';
import groupBy from 'lodash/groupBy';
import sortBy from 'lodash/sortBy';

import { useDiscovery } from './useDiscovery';
import reportsStrings from './reportsStrings';
import styles from './Knowledge.module.scss';

// Discovery records are projections supplied by the workspace provider.
const record = PropTypes.shape({});
const reportType = PropTypes.shape({
  text: PropTypes.string,
  type: PropTypes.string,
  revision: PropTypes.number,
});
const workspaceType = PropTypes.shape({
  item: PropTypes.shape({
    title: PropTypes.string,
    status: PropTypes.string,
    description: PropTypes.string,
    objective: PropTypes.string,
    scope: PropTypes.string,
  }),
  topics: PropTypes.arrayOf(record),
  questions: PropTypes.arrayOf(record),
  answers: PropTypes.arrayOf(record),
  comments: PropTypes.arrayOf(record),
  documents: PropTypes.arrayOf(reportType),
  sources: PropTypes.arrayOf(record),
});
const labelFor = (t, value) => {
  if (!value) return '';
  const key = `report${value.charAt(0).toUpperCase()}${value.slice(1)}`;
  return reportsStrings[key] ? t(`discovery.${key}`) : value;
};
const root = (id) => `/discoveries/${encodeURIComponent(id)}`;
const author = (data, id) => data.members.find((member) => member.id === id)?.name || id;
const attribution = (data, entry) =>
  [
    author(data, entry.userId),
    entry.createdAt && new Date(entry.createdAt).toLocaleString(),
    entry.channel,
  ]
    .filter(Boolean)
    .join(' · ');
const answerText = (answer) =>
  [answer.text, answer.choices?.join(', '), answer.alternative, answer.explanation]
    .filter(Boolean)
    .join(' — ');

const useOperation = () => {
  const { busy } = useDiscovery();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const perform = async (operation) => {
    setPending(true);
    setFailed(false);
    try {
      await operation();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };
  return { perform, disabled: busy || pending, failed };
};

function Failure() {
  const [t] = useTranslation();
  const { refresh } = useDiscovery();
  return (
    <div role="alert">
      {t('discovery.reportFailed')}{' '}
      <Button type="button" size="mini" onClick={() => refresh()}>
        {t('discovery.reportRefresh')}
      </Button>
    </div>
  );
}

// A fresh query or workspace revision discards the entire cursor chain, including late responses.
function Pages({ query, children }) {
  const [t] = useTranslation();
  const { state, request } = useDiscovery();
  const latest = useRef(request);
  const [result, setResult] = useState(null);
  const [after, setAfter] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const path = `${root(state.item.id)}?${new URLSearchParams(query)}`;
  useEffect(() => {
    latest.current = request;
  }, [request]);
  useEffect(() => {
    let active = true;
    const cursor = after ? `&after=${encodeURIComponent(after)}` : '';
    latest
      .current('get', path + cursor)
      .then((page) => {
        if (active)
          setResult((previous) => ({
            ...previous,
            ...page,
            next: page.next,
            items: [...(previous?.items || []), ...(page.items || [])],
          }));
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [path, after, attempt]);
  if (failed)
    return (
      <>
        <Failure />
        <Button
          onClick={() => {
            setFailed(false);
            setResult(null);
            setAfter(null);
            setAttempt(attempt + 1);
          }}
        >
          {t('discovery.reportRetry')}
        </Button>
      </>
    );
  const loading = !result || (after && after === result.next);
  return (
    <>
      {result && children(result)}
      {loading && <p role="status">{t('discovery.reportLoading')}</p>}
      {!loading && result.next && (
        <Button onClick={() => setAfter(result.next)}>{t('discovery.reportMore')}</Button>
      )}
    </>
  );
}
Pages.propTypes = { query: record.isRequired, children: PropTypes.func.isRequired };

// Unlike the general card renderer, never emit image tags or allow embedded HTML.
const markdown = new MarkdownIt({ html: false, breaks: true, linkify: true });
const reference = /^#(question|decision|answer)-([\w-]+)$/;
markdown.validateLink = (href) => reference.test(href) || /^(https?:\/\/|mailto:)/i.test(href);
markdown.renderer.rules.image = (tokens, index) => markdown.utils.escapeHtml(tokens[index].content);
markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  const href = token.attrGet('href');
  const match = reference.exec(href);
  if (match) {
    env.references.set(href, match);
    token.attrSet('href', `#${env.prefix}${href.slice(1)}`);
  } else {
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noopener noreferrer');
  }
  return renderer.renderToken(tokens, index, options);
};

const evidenceText = (kind, item) => {
  if (!item) return null;
  if (kind === 'answer') return answerText(item);
  if (kind === 'decision') return item.conclusion?.text;
  return item.prompt;
};

function HistoryDetails({ summary, children }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{summary}</summary>
      {open && children}
    </details>
  );
}
HistoryDetails.propTypes = {
  summary: PropTypes.string.isRequired,
  children: PropTypes.node.isRequired,
};

function Reader({ data, document }) {
  const [t] = useTranslation();
  const prefix = useId();
  const { html, references } = useMemo(() => {
    const env = { prefix, references: new Map() };
    return {
      html: markdown.render(document.text || '', env),
      references: [...env.references.values()],
    };
  }, [prefix, document.text]);
  return (
    <div className={styles.reader}>
      {/* eslint-disable-next-line react/no-danger */}
      <div className="yfm" dangerouslySetInnerHTML={{ __html: html }} />
      {references.map(([href, kind, id]) => {
        const answer = kind === 'answer';
        const item = (answer ? data.answers : data.questions).find((row) => row.id === id);
        return (
          <div className={styles.evidence} tabIndex={-1} id={prefix + href.slice(1)} key={href}>
            <strong>{href.slice(1)}</strong>{' '}
            {item && item.revision > document.revision ? (
              <HistoryDetails summary={t('discovery.reportHistory')}>
                <Pages
                  query={{ view: 'history', kind: answer ? 'answer' : 'question', entityId: id }}
                >
                  {({ items, next }) => {
                    const version = items
                      .filter((row) => row.revision <= document.revision)
                      .sort((a, b) => b.revision - a.revision)[0];
                    return (
                      evidenceText(kind, version?.record) || (!next && t('discovery.reportMissing'))
                    );
                  }}
                </Pages>
              </HistoryDetails>
            ) : (
              evidenceText(kind, item) || t('discovery.reportMissing')
            )}
          </div>
        );
      })}
    </div>
  );
}
Reader.propTypes = { data: workspaceType.isRequired, document: reportType.isRequired };

function Editor({ document, close }) {
  const [t] = useTranslation();
  const { state, run, pendingDrafts } = useDiscovery();
  const { perform, disabled, failed } = useOperation();
  const [recovered] = useState(() => pendingDrafts.get('report'));
  const [base] = useState(recovered?.base ?? state.item.revision);
  const stale = base !== state.item.revision;
  // Use Planner's Gravity editor in markup mode only: WYSIWYG would load remote images.
  const editor = useMarkdownEditor({
    initial: { markup: recovered?.text ?? document.text ?? '', mode: 'markup' },
    markupConfig: { parseHtmlOnPaste: false },
    experimental: { beforeEditorModeChange: () => false },
  });
  // The provider owns this map only for this account and Discovery. An
  // interrupted edit retains its original base and cannot overwrite a newer head.
  useEffect(() => {
    const remember = () => {
      pendingDrafts.set('report', { type: document.type, text: editor.getValue(), base });
    };
    editor.on('change', remember);
    return () => editor.off('change', remember);
  }, [editor, pendingDrafts, document.type, base]);
  const finish = () => {
    pendingDrafts.delete('report');
    close();
  };
  const save = () =>
    perform(async () => {
      await run('saveDocument', { type: document.type, text: editor.getValue() });
      finish();
    });
  const options = [
    ...state.questions.map((q) => ['question', t('discovery.reportQuestion'), q]),
    ...state.questions
      .filter((q) => q.conclusion)
      .map((q) => ['decision', t('discovery.reportDecision'), q]),
    ...state.answers.map((a) => ['answer', t('discovery.reportAnswer'), a]),
  ];
  return (
    <div className={styles.editor}>
      <p>{t('discovery.reportAudience')}</p>
      <MarkdownEditorView editor={editor} settingsVisible={false} stickyToolbar />
      <div className={styles.row}>
        <select
          aria-label={t('discovery.reportInsert')}
          value=""
          onChange={(event) => editor.insert(event.target.value)}
        >
          <option value="" disabled>
            {t('discovery.reportInsert')}
          </option>
          {options.map(([kind, label, item]) => {
            const key = `${kind}-${item.id}`;
            return (
              <option key={key} value={`[${label} ${item.id}](#${key})`}>
                {label} · {evidenceText(kind, item).slice(0, 100)} · {item.id}
              </option>
            );
          })}
        </select>
        <Button positive disabled={disabled || stale} onClick={save}>
          {t('action.save')}
        </Button>
        <Button disabled={disabled} onClick={finish}>
          {t('action.cancel')}
        </Button>
      </div>
      {stale && <p role="alert">{t('discovery.reportStale')}</p>}
      {failed && <Failure />}
    </div>
  );
}
Editor.propTypes = { document: reportType.isRequired, close: PropTypes.func.isRequired };

function Downloads({ snapshotId }) {
  const [t] = useTranslation();
  const { state, download } = useDiscovery();
  const { perform, disabled, failed } = useOperation();
  const suffix = snapshotId ? `&snapshotId=${encodeURIComponent(snapshotId)}` : '';
  return (
    <div className={styles.row}>
      {t('discovery.reportDownload')}
      {['md', 'pdf'].map((format) => (
        <Button
          key={format}
          size="small"
          icon="download"
          disabled={disabled}
          content={t(format === 'md' ? 'discovery.reportMarkdown' : 'discovery.reportPdf')}
          onClick={() =>
            perform(() =>
              download(
                `${root(state.item.id)}/export?format=${format}${suffix}`,
                `findings${snapshotId ? `-${snapshotId}` : ''}.${format}`,
              ),
            )
          }
        />
      ))}
      {failed && <Failure />}
    </div>
  );
}
Downloads.propTypes = { snapshotId: PropTypes.string.isRequired };

function Reports({ data, snapshotId, editable, editing, setEditing }) {
  const [t] = useTranslation();
  const [history, setHistory] = useState(null);
  return ['findings', 'notes'].map((type) => {
    const document = data.documents.find((doc) => doc.type === type) || { type, text: '' };
    const findings = type === 'findings';
    return (
      <section key={type}>
        <div className={styles.row}>
          <h3>{t(findings ? 'discovery.reportFindings' : 'discovery.reportNotes')}</h3>
          {document.revision && (
            <small>{t('discovery.reportRevision', { revision: document.revision })}</small>
          )}
          {editable && !editing && (
            <Button
              size="small"
              icon="edit"
              content={t('action.edit')}
              onClick={() => setEditing(type)}
            />
          )}
          {!snapshotId && document.id && (
            <Button
              size="small"
              aria-expanded={history === type}
              onClick={() => setHistory(history === type ? null : type)}
            >
              {t('discovery.reportHistory')}
            </Button>
          )}
        </div>
        {!findings && editable && <p className={styles.muted}>{t('discovery.reportNotesHint')}</p>}
        {editable && editing === type ? (
          <Editor document={document} close={() => setEditing(null)} />
        ) : (
          <Reader data={data} document={document} />
        )}
        {!document.text && editing !== type && (
          <p className={styles.muted}>{t('discovery.reportEmpty')}</p>
        )}
        {findings && document.id && <Downloads snapshotId={snapshotId} />}
        {history === type && (
          <Pages
            key={document.revision}
            query={{ view: 'history', kind: 'document', entityId: document.id }}
          >
            {({ items }) =>
              items.map((version) => (
                <HistoryDetails
                  key={`${version.revision}-${version.ordinal}`}
                  summary={`${t('discovery.reportRevision', { revision: version.revision })} · ${attribution(data, version)}`}
                >
                  {version.reason}
                  {version.record && <Reader data={data} document={version.record} />}
                </HistoryDetails>
              ))
            }
          </Pages>
        )}
      </section>
    );
  });
}
Reports.propTypes = {
  data: workspaceType.isRequired,
  snapshotId: PropTypes.string.isRequired,
  editable: PropTypes.bool.isRequired,
  editing: PropTypes.string,
  setEditing: PropTypes.func,
};
Reports.defaultProps = { editing: null, setEditing: undefined };

function Sources({ data, editable }) {
  const [t] = useTranslation();
  const { state, upload, download, run } = useDiscovery();
  const { perform, disabled, failed } = useOperation();
  const inputId = useId();
  const answers = new Set(data.answers.flatMap((answer) => answer.fileIds || []));
  return (
    <section>
      <h3>{t('discovery.reportSources')}</h3>
      {editable && (
        <>
          <p className={styles.muted}>{t('discovery.reportAudience')}</p>
          <label htmlFor={inputId}>{t('discovery.reportUpload')}</label>
          <input
            id={inputId}
            type="file"
            disabled={disabled}
            onChange={(event) => {
              const input = event.target;
              const [file] = input.files;
              input.value = '';
              if (file) perform(() => upload(file));
            }}
          />
        </>
      )}
      {data.sources
        .filter((source) => !source.questionId && !source.answerId && !answers.has(source.id))
        .map((source) => (
          <div className={styles.row} key={source.id}>
            <Button
              size="small"
              disabled={disabled}
              icon="download"
              content={source.name}
              onClick={() =>
                perform(() =>
                  download(
                    `${root(state.item.id)}/files/${encodeURIComponent(source.id)}`,
                    source.name,
                  ),
                )
              }
            />
            {editable && (
              <Button
                size="mini"
                disabled={disabled}
                onClick={() => perform(() => run('detachSource', { sourceId: source.id }))}
              >
                {t('discovery.reportDetach')}
              </Button>
            )}
          </div>
        ))}
      {failed && <Failure />}
    </section>
  );
}
Sources.propTypes = { data: workspaceType.isRequired, editable: PropTypes.bool.isRequired };

function Capture() {
  const [t] = useTranslation();
  const { run } = useDiscovery();
  const { perform, disabled, failed } = useOperation();
  const [open, setOpen] = useState(false);
  if (!open) return <Button onClick={() => setOpen(true)}>{t('discovery.reportCapture')}</Button>;
  return (
    <Form
      onSubmit={(event) => {
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        perform(async () => {
          await run('snapshot', fields);
          setOpen(false);
        });
      }}
    >
      <Form.Input required name="title" label={t('discovery.reportTitle')} />
      <Form.Input required name="reason" label={t('discovery.reportReason')} />
      <Form.TextArea required name="summary" label={t('discovery.reportSummary')} />
      <Button positive disabled={disabled} type="submit">
        {t('discovery.reportCapture')}
      </Button>
      <Button disabled={disabled} type="button" onClick={() => setOpen(false)}>
        {t('action.cancel')}
      </Button>
      {failed && <Failure />}
    </Form>
  );
}

function Timeline({ navigate, editable }) {
  const [t] = useTranslation();
  const { state } = useDiscovery();
  const [targets, setTargets] = useState({});
  const snapshots = sortBy(state.snapshots, 'capturedRevision').reverse();
  return (
    <section>
      <h3>{t('discovery.reportSnapshots')}</h3>
      {editable && <Capture />}
      {snapshots.map((snapshot) => (
        <article key={snapshot.id}>
          <h4>
            {snapshot.title} ·{' '}
            {t('discovery.reportRevision', { revision: snapshot.capturedRevision })}
          </h4>
          <small>{attribution(state, snapshot)}</small>
          <p>
            {t('discovery.reportReason')}: {snapshot.reason}
          </p>
          <p>
            {t('discovery.reportSummary')}: {snapshot.summary}
          </p>
          <div className={styles.row}>
            <Button onClick={() => navigate({ view: 'snapshot', snapshotId: snapshot.id })}>
              {t('discovery.reportRead')}
            </Button>
            <select
              aria-label={t('discovery.reportWith')}
              value={targets[snapshot.id] || ''}
              onChange={(event) => setTargets({ ...targets, [snapshot.id]: event.target.value })}
            >
              <option value="">{t('discovery.reportLive')}</option>
              {snapshots
                .filter((other) => other.id !== snapshot.id)
                .map((other) => (
                  <option key={other.id} value={other.id}>
                    {other.title} · {other.capturedRevision}
                  </option>
                ))}
            </select>
            <Button
              onClick={() =>
                navigate({
                  view: 'compare',
                  snapshotId: snapshot.id,
                  ...(targets[snapshot.id] && { toSnapshotId: targets[snapshot.id] }),
                  limit: 25,
                })
              }
            >
              {t('discovery.reportCompare')}
            </Button>
          </div>
        </article>
      ))}
    </section>
  );
}
Timeline.propTypes = { navigate: PropTypes.func.isRequired, editable: PropTypes.bool.isRequired };

// Flatten iteratively so a deep captured branch never consumes the JS call stack.
const orderedQuestions = (questions) => {
  const groups = groupBy(
    sortBy(questions, ['position', 'id']),
    (question) => question.parentId || '',
  );
  const stack = (groups[''] || []).map((question) => [question, 1]).reverse();
  const result = [];
  while (stack.length) {
    const [question, level] = stack.pop();
    result.push([question, level]);
    (groups[question.id] || []).reverse().forEach((child) => stack.push([child, level + 1]));
  }
  return result;
};

function Discussion({ data }) {
  const [t] = useTranslation();
  const { state, download } = useDiscovery();
  const { perform, disabled, failed } = useOperation();
  const questions = groupBy(data.questions, 'topicId');
  const answers = groupBy(data.answers, 'questionId');
  const comments = groupBy(data.comments, 'answerId');
  return (
    <section>
      <h3>{t('discovery.reportDiscussion')}</h3>
      {sortBy(data.topics, ['position', 'id']).map((topic) => (
        <article key={topic.id}>
          <h4>{topic.title}</h4>
          <p>{topic.introduction}</p>
          {orderedQuestions(questions[topic.id] || []).map(([question, level]) => (
            <details key={question.id} style={{ marginInlineStart: `${Math.min(level - 1, 5)}em` }}>
              <summary>
                {t('discovery.reportLevel', { level })} · {question.prompt} ·{' '}
                {labelFor(t, question.state)} {question.needsReview && t('discovery.reportReview')}
              </summary>
              <small>
                {question.id} · {t('discovery.reportRevision', { revision: question.revision })}
              </small>
              <p>{question.options?.join(' · ')}</p>
              <p>
                {question.reason} {question.replacementId}
              </p>
              {question.conclusion && (
                <blockquote>
                  <strong>{t('discovery.reportDecision')}</strong> {question.conclusion.text}
                  <p>{question.conclusion.reason}</p>
                  {question.conclusion.evidence?.map(({ answerId, revision }) => (
                    <small key={answerId}>
                      {answerId} · {t('discovery.reportRevision', { revision })}{' '}
                    </small>
                  ))}
                </blockquote>
              )}
              {(answers[question.id] || []).map((answer) => (
                <article key={answer.id}>
                  <small>
                    {attribution(data, answer)} · {answer.id} ·{' '}
                    {t('discovery.reportRevision', { revision: answer.revision })}
                  </small>
                  {answer.promptVersion !== question.promptVersion && (
                    <p>
                      {answer.prompt} · {answer.options?.join(' · ')}
                    </p>
                  )}
                  <p>{answerText(answer)}</p>
                  {answer.fileIds?.map((id) => {
                    const name = data.sources.find((source) => source.id === id)?.name || id;
                    return (
                      <Button
                        disabled={disabled}
                        size="small"
                        key={id}
                        icon="download"
                        content={name}
                        onClick={() =>
                          perform(() =>
                            download(
                              `${root(state.item.id)}/files/${encodeURIComponent(id)}`,
                              name,
                            ),
                          )
                        }
                      />
                    );
                  })}
                  {(comments[answer.id] || []).map((comment) => (
                    <blockquote key={comment.id}>
                      <small>{attribution(data, comment)}</small>
                      <p>{comment.text}</p>
                    </blockquote>
                  ))}
                </article>
              ))}
            </details>
          ))}
        </article>
      ))}
      {failed && <Failure />}
    </section>
  );
}
Discussion.propTypes = { data: workspaceType.isRequired };

function Snapshot({ data, snapshotId }) {
  const [t] = useTranslation();
  return (
    <>
      <h3>
        {data.item.title} · {labelFor(t, data.item.status)}
      </h3>
      <p>{data.item.description}</p>
      <p>
        {t('discovery.reportObjective')}: {data.item.objective}
      </p>
      <p>
        {t('discovery.reportScope')}: {data.item.scope}
      </p>
      <Reports data={data} snapshotId={snapshotId} editable={false} />
      <Sources data={data} editable={false} />
      <Discussion data={data} />
    </>
  );
}
Snapshot.propTypes = { data: workspaceType.isRequired, snapshotId: PropTypes.string.isRequired };

function ChangeRecord({ value }) {
  const [t] = useTranslation();
  if (!value) return '—';
  const text = value.prompt || value.title || value.name;
  return (
    <>
      {value.revision && (
        <small>{t('discovery.reportRevision', { revision: value.revision })}</small>
      )}
      {text && <p>{text}</p>}
      {value.state && <p>{labelFor(t, value.state)}</p>}
      {value.conclusion && <blockquote>{value.conclusion.text}</blockquote>}
      {value.type === 'findings' || value.type === 'notes' ? (
        <pre>{value.text}</pre>
      ) : (
        <p>{answerText(value)}</p>
      )}
      <details>
        <summary>{t('discovery.reportDetails')}</summary>
        <pre>{JSON.stringify(value, null, 2)}</pre>
      </details>
    </>
  );
}
ChangeRecord.propTypes = {
  value: PropTypes.shape({
    prompt: PropTypes.string,
    title: PropTypes.string,
    name: PropTypes.string,
    revision: PropTypes.number,
    state: PropTypes.string,
    conclusion: PropTypes.shape({ text: PropTypes.string }),
    type: PropTypes.string,
    text: PropTypes.string,
  }),
};
ChangeRecord.defaultProps = { value: null };

function Comparison({ data }) {
  const [t] = useTranslation();
  return (
    <>
      <p>
        {Object.entries(data.counts || {})
          .map(
            ([kind, count]) =>
              `${labelFor(t, kind)}: ${typeof count === 'object' ? JSON.stringify(count) : count}`,
          )
          .join(' · ')}
      </p>
      {!data.items.length && <p>{t('discovery.reportNoChanges')}</p>}
      {data.items.map(({ kind, entityId, change, before, after }) => (
        <details key={`${kind}-${entityId}-${change}`}>
          <summary>
            {labelFor(t, kind)} · {entityId} · {labelFor(t, change)}{' '}
            {after?.needsReview && t('discovery.reportReview')}
          </summary>
          <div className={styles.diff}>
            {[
              ['discovery.reportBefore', before],
              ['discovery.reportAfter', after],
            ].map(([label, value]) => (
              <div key={label}>
                <strong>{t(label)}</strong>
                <ChangeRecord value={value} />
              </div>
            ))}
          </div>
        </details>
      ))}
    </>
  );
}
Comparison.propTypes = {
  data: PropTypes.shape({ counts: record, items: PropTypes.arrayOf(record) }).isRequired,
};

function Workspace() {
  const [t] = useTranslation();
  const { state, pendingDrafts } = useDiscovery();
  const [query, navigate] = useState(null);
  const editable = state.item.isMember && state.item.status !== 'archived';
  const [editing, setEditing] = useState(() =>
    editable ? (pendingDrafts.get('report')?.type ?? null) : null,
  );
  const snapshot = state.snapshots.find((item) => item.id === query?.snapshotId);
  const target = state.snapshots.find((item) => item.id === query?.toSnapshotId);
  if (snapshot)
    return (
      <div className={styles.wrapper}>
        <Button onClick={() => navigate(null)}>{t('discovery.reportBack')}</Button>
        <h3>
          {t(query.view === 'snapshot' ? 'discovery.reportReadOnly' : 'discovery.reportCompare')} ·{' '}
          {snapshot.title} ·{' '}
          {t('discovery.reportRevision', { revision: snapshot.capturedRevision })}{' '}
          {query.view === 'compare' && `→ ${target?.title || t('discovery.reportLive')}`}
        </h3>
        <small>{attribution(state, snapshot)}</small>
        <p>
          {t('discovery.reportReason')}: {snapshot.reason}
        </p>
        <p>
          {t('discovery.reportSummary')}: {snapshot.summary}
        </p>
        <Pages key={state.readGeneration ?? state.item.revision} query={query}>
          {(data) =>
            query.view === 'snapshot' ? (
              <Snapshot data={data} snapshotId={snapshot.id} />
            ) : (
              <Comparison data={data} />
            )
          }
        </Pages>
      </div>
    );
  return (
    <div className={styles.wrapper}>
      <Reports
        data={state}
        snapshotId=""
        editable={editable}
        editing={editing}
        setEditing={setEditing}
      />
      {(!editing || !editable) && (
        <>
          <Sources data={state} editable={editable && state.item.status !== 'completed'} />
          <Timeline navigate={navigate} editable={editable} />
        </>
      )}
    </div>
  );
}

function Knowledge() {
  const { state } = useDiscovery();
  return state?.item ? (
    <Workspace
      key={`${state.item.id}-${state.item.isMember}-${state.item.status === 'archived'}`}
    />
  ) : null;
}

export default Knowledge;
