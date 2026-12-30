import React, { useState } from 'react';
import isEqual from 'lodash/isEqual';
import PropTypes from 'prop-types';
import { ChevronRight, MessagesSquare } from 'lucide-react';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';

import selectors from '../../selectors';
import { useDiscovery } from './useDiscovery';
import useLeaveGuard from './useLeaveGuard';
import ParticipantAvatar from './ParticipantAvatar';
import styles from './Interview.module.scss';

const toggle = (values, value) =>
  values.includes(value) ? values.filter((item) => item !== value) : [...values, value];

export function FileLink({ id, name }) {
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
FileLink.propTypes = {
  id: PropTypes.string.isRequired,
  name: PropTypes.string.isRequired,
};

export function Failure() {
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
  const fieldId = React.useId();
  const [text, setText] = useState(comment?.text || '');
  const [mentions, setMentions] = useState(comment?.mentionUserIds || []);
  const [revision] = useState(comment?.revision);
  const [failed, setFailed] = useState(false);
  const [original] = useState({ text, mentions });
  const others = state.members.filter(
    ({ id, eligible }) => id !== userId && (eligible !== false || original.mentions.includes(id)),
  );
  const dirty = text !== original.text || !isEqual(mentions, original.mentions);
  useLeaveGuard({ busy: !!busy, dirty });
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
        <details open={original.mentions.length > 0 || undefined}>
          <summary>{t('discovery.interviewMention')}</summary>
          {others.map(({ id, name, eligible }) => (
            <label htmlFor={`${fieldId}-${id}`} key={id}>
              <input
                id={`${fieldId}-${id}`}
                type="checkbox"
                checked={mentions.includes(id)}
                disabled={busy || (eligible === false && !mentions.includes(id))}
                onChange={() => setMentions(toggle(mentions, id))}
              />{' '}
              {name || t('discovery.directUnavailable')}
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
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            // eslint-disable-next-line no-alert
            if (!dirty || window.confirm(t('discovery.interviewDiscardComment'))) onClose();
          }}
        >
          {t('discovery.interviewCancel')}
        </button>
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

export function Response({ answer }) {
  const { state } = useDiscovery();
  const [t] = useTranslation();
  const choices = answer.choices?.map((value) => {
    if (!answer.options?.length && ['yes', 'no'].includes(value))
      return t(value === 'yes' ? 'discovery.interviewYes' : 'discovery.interviewNo');
    return value;
  });
  return (
    <>
      <p>{answer.text || answer.alternative || choices?.join(', ')}</p>
      {answer.explanation && <p>{answer.explanation}</p>}
      {answer.fileIds?.map((id, index) => (
        <FileLink
          key={id}
          id={id}
          name={
            state.sources.find((source) => source.id === id)?.name ||
            t('discovery.interviewFile', { number: index + 1 })
          }
        />
      ))}
    </>
  );
}
Response.propTypes = {
  answer: PropTypes.shape({
    text: PropTypes.string,
    alternative: PropTypes.string,
    explanation: PropTypes.string,
    options: PropTypes.arrayOf(PropTypes.string),
    choices: PropTypes.arrayOf(PropTypes.string),
    fileIds: PropTypes.arrayOf(PropTypes.string),
  }).isRequired,
};

function History({ answerId, stamp }) {
  const [t] = useTranslation();
  const { state, request } = useDiscovery();
  const [page, setPage] = useState(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = async () => {
    setFailed(false);
    setLoading(true);
    const query = new URLSearchParams({
      view: 'history',
      kind: 'answer',
      entityId: answerId,
      throughRevision: state.item.revision,
    });
    if (page?.next) query.set('after', page.next);
    try {
      const result = await request('get', `/discoveries/${state.item.id}?${query}`);
      setPage({
        items: [...(page?.items || []), ...result.items],
        next: result.next,
      });
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };
  return (
    <details
      onToggle={(event) => {
        if (event.currentTarget.open && !page && !loading) load();
      }}
    >
      <summary>{t('discovery.interviewHistory')}</summary>
      {page?.items.map(
        ({ record, revision }) =>
          record && (
            <div className={styles.comment} key={revision}>
              {stamp(record)}
              <Response answer={record} />
            </div>
          ),
      )}
      {failed && <Failure />}
      {(failed || page?.next) && (
        <button type="button" disabled={loading} onClick={load}>
          {t(failed ? 'discovery.interviewRetry' : 'discovery.interviewMore')}
        </button>
      )}
      {loading && <small role="status">{t('discovery.interviewHistoryLoading')}</small>}
    </details>
  );
}
History.propTypes = {
  answerId: PropTypes.string.isRequired,
  stamp: PropTypes.func.isRequired,
};

function Reply({ answerId }) {
  const [t] = useTranslation();
  const [open, setOpen] = useState(false);
  return open ? (
    <CommentForm answerId={answerId} onClose={() => setOpen(false)} />
  ) : (
    <button type="button" onClick={() => setOpen(true)}>
      {t('discovery.interviewComment')}
    </button>
  );
}
Reply.propTypes = { answerId: PropTypes.string.isRequired };

export default function Discussion({ questionId, promptVersion }) {
  const [t] = useTranslation();
  const { state, run, busy } = useDiscovery();
  const userId = useSelector(selectors.selectCurrentUserId);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [failed, setFailed] = useState(false);
  const { item } = state;
  const active = item.status === 'active';
  const write = active && item.isMember;
  const members = new Map(state.members.map((member) => [member.id, member]));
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

  const author = (id) => members.get(id)?.name || t('discovery.interviewUnknown');
  const stamp = (record) => (
    <div className={styles.row}>
      <strong>{author(record.userId)}</strong>
      {record.revision && (
        <small>{t('discovery.interviewRevision', { revision: record.revision })}</small>
      )}
      {record.createdAt && (
        <small>{new Date(record.updatedAt || record.createdAt).toLocaleString()}</small>
      )}
    </div>
  );
  const threads = new Map(answers.map(({ id }) => [id, []]));
  state.comments.forEach((comment) => threads.get(comment.answerId)?.push(comment));
  const replies = answers.reduce((count, answer) => count + threads.get(answer.id).length, 0);
  const contributors = [...new Set(answers.map(({ userId: id }) => id))]
    .map((id) => members.get(id))
    .filter((member) => member?.name?.trim())
    .slice(0, 3);
  return (
    <details className={styles.discussion} open={!write || undefined}>
      <summary>
        <MessagesSquare size={18} strokeWidth={1.75} />
        <span>
          {t('discovery.interviewAnswers', { count: answers.length })} ·{' '}
          {t('discovery.interviewReplies', { count: replies })}
        </span>
        <span className={styles.people} aria-hidden="true">
          {contributors.map((member) => (
            <ParticipantAvatar key={member.id} member={member} size="tiny" />
          ))}
        </span>
        <ChevronRight className={styles.arrow} size={18} strokeWidth={1.75} />
      </summary>
      {!answers.length && <p>{t('discovery.interviewNoAnswers')}</p>}
      {answers.map((answer) => (
        <article key={answer.id} className={styles.answer}>
          {stamp(answer)}
          {answer.promptVersion !== promptVersion && (
            <small>
              {t('discovery.interviewEarlier', { prompt: answer.prompt })}{' '}
              {(answer.options || []).join(' · ')}
            </small>
          )}
          <Response answer={answer} />
          <History
            key={state.readGeneration ?? state.item.revision}
            answerId={answer.id}
            stamp={stamp}
          />
          {threads.get(answer.id).map((comment) => {
            const mine = write && comment.userId === userId;
            return (
              <div className={styles.comment} key={comment.id}>
                {stamp(comment)}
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
                      <small key={id}>@{author(id)} </small>
                    ))}
                    <div className={styles.row}>
                      {mine && (
                        <button
                          type="button"
                          disabled={!!editing || busy}
                          onClick={() => setEditing(comment.id)}
                        >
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

          {write && <Reply answerId={answer.id} />}
        </article>
      ))}
    </details>
  );
}
Discussion.propTypes = {
  questionId: PropTypes.string.isRequired,
  promptVersion: PropTypes.number.isRequired,
};
