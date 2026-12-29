import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';

import { useDiscovery } from './useDiscovery';
import {
  decision,
  destinations,
  isLive,
  positionAt,
  publication,
  questionData,
  replacements,
} from './tree';
import {
  answerBody,
  audienceLabel,
  draftAudience,
  everyone,
  initialAudience,
  key,
  unavailable,
} from './review';
import RespondentPicker, { audienceType } from './RespondentPicker';
import PublicationPreview from './PublicationPreview';
import styles from './Questions.module.scss';

const types = ['text', 'single', 'multiple', 'yesNo'];
const toggle = (items, id) =>
  items.includes(id) ? items.filter((item) => item !== id) : [...items, id];

export default function ReviewEditor({ editor, tree, drafts, execute, setError, onDirty }) {
  const { t } = useTranslation();
  const {
    state: { item, members, eligibilityToken },
    busy,
  } = useDiscovery();
  const { sections, children, roots, byId } = tree;
  const { mode, record } = editor;
  const active = item.isMember && item.status === 'active';
  const editable = active || (item.isMember && item.status === 'draft');
  const preview = editor.eligibilityToken ? { eligibilityToken: editor.eligibilityToken } : {};
  const publishing = mode === 'publish';
  const [target, setTarget] = useState(record.topicId);
  const [type, setType] = useState(record.type || 'text');
  const [options, setOptions] = useState(record.options?.join('\n') || '');
  const [branch, setBranch] = useState(false);
  const [selected, setSelected] = useState([]);
  const { questionIds, missing } = publication(sections, selected);
  const topics = new Map(sections.map(({ topic }) => [topic.id, topic]));
  const roster = new Map(
    members
      .filter(({ eligible }) => eligible !== false)
      .map(({ id, name }) => [id, name || t('discovery.treeUnknown')]),
  );
  const topicDefault = topics.get(target)?.defaultRespondents || everyone;
  const draft = !record.id || record.state === 'draft';
  const clarifying = mode === 'clarify';
  const picking =
    mode === 'topic' || mode === 'respondents' || clarifying || (mode === 'question' && draft);
  const stale =
    editor.invalidated ||
    editor.revision !== item.revision ||
    ((publishing || picking) && editor.eligibilityToken !== eligibilityToken);
  const [choice, setChoice] = useState(null);
  const audience = choice || initialAudience(mode, record);
  const respondents =
    audience.mode === 'selected'
      ? { mode: audience.mode, userIds: audience.userIds || [] }
      : { mode: audience.mode };
  const audiences = publishing
    ? questionIds.map((id) => {
        const question = byId.get(id);
        return draftAudience(question, topics.get(question.topicId));
      })
    : [];
  const effectiveChoice = audience.mode === 'topic' ? topicDefault : audience;
  const invalid =
    (picking &&
      effectiveChoice.mode === 'selected' &&
      (!effectiveChoice.userIds?.length ||
        effectiveChoice.userIds.length > 100 ||
        unavailable(effectiveChoice, roster).length > 0)) ||
    audiences.some((entry) => unavailable(entry, roster).length > 0);
  const picker = picking && (
    <RespondentPicker
      roster={roster}
      value={audience}
      clarify={clarifying}
      topicDefault={draft && ['question', 'respondents'].includes(mode) ? topicDefault : null}
      onChange={(value) => {
        setChoice(value);
        onDirty();
      }}
    />
  );
  const submit = (event) => {
    event.preventDefault();
    if (busy || stale || !editable || invalid) return;

    const form = new FormData(event.currentTarget);
    if (
      ['title', 'prompt', 'reason', 'text'].some(
        (field) => form.has(field) && !form.get(field).trim(),
      )
    ) {
      setError(t('discovery.treeRequired'));
      return;
    }
    if (mode === 'publish') {
      if (active && questionIds.length && !missing && questionIds.length <= 100)
        execute('publish', { questionIds, ...preview });
    } else if (mode === 'respondents') {
      execute('setRespondents', { questionId: record.id, respondents, ...preview });
    } else if (mode === 'reply') {
      if (active)
        execute('comment', {
          answerId: record.id,
          text: form.get('text').trim(),
          mentionUserIds: form.getAll('mention'),
        });
    } else if (mode === 'topic') {
      execute('saveTopic', {
        ...(record.id ? { id: record.id } : {}),
        title: form.get('title').trim(),
        introduction: form.get('introduction').trim(),
        position: record.position,
        ...(choice && { defaultRespondents: respondents }),
      });
    } else if (mode === 'question') {
      const data = questionData(form, record);
      if (data && data.options.length <= 100 && data.options.every((value) => value.length <= 500))
        execute('saveQuestion', choice ? { ...data, respondents } : data);
      else setError(t('discovery.treeInvalidOptions'));
    } else if (mode === 'move') {
      const parentId = form.get('parentId') || null;
      const siblings = parentId ? children.get(parentId) : roots.get(target);
      execute('moveQuestion', {
        questionId: record.id,
        topicId: target,
        parentId,
        position: positionAt(siblings.filter((entry) => entry.id !== record.id)),
      });
    } else if (active && ['clarify', 'reopen', 'retire'].includes(mode)) {
      const data = decision(form, record.id, []);
      if (clarifying && respondents.mode === 'selected')
        data.clarificationUserIds = respondents.userIds;
      execute('transition', data);
    }
  };

  const fields = () => {
    if (mode === 'topic')
      return (
        <>
          <label htmlFor="tree-title">
            {t('discovery.treeTitle')}
            <input
              maxLength={500}
              id="tree-title"
              name="title"
              required
              defaultValue={record.title}
            />
          </label>
          <label htmlFor="tree-intro">
            {t('discovery.treeIntroduction')}
            <textarea
              maxLength={50000}
              id="tree-intro"
              name="introduction"
              defaultValue={record.introduction}
            />
          </label>
        </>
      );
    if (mode === 'move') {
      const section = sections.find((entry) => entry.topic.id === target);
      return (
        <>
          <label htmlFor="tree-topic">
            {t('discovery.treeTopic')}
            <select id="tree-topic" value={target} onChange={(e) => setTarget(e.target.value)}>
              {sections.map(({ topic: destination }) => (
                <option key={destination.id} value={destination.id}>
                  {destination.title}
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
              {destinations(section?.rows || [], record).map(({ q: parent, depth }) => (
                <option key={parent.id} value={parent.id}>
                  {t('discovery.treeLevel', { level: depth + 1 })} · {parent.prompt}
                </option>
              ))}
            </select>
          </label>
          <p>{t('discovery.directMove', { names: audienceLabel(topicDefault, roster, t) })}</p>
        </>
      );
    }

    return (
      <>
        <label htmlFor="tree-prompt">
          {t('discovery.treePrompt')}
          <textarea
            maxLength={20000}
            id="tree-prompt"
            name="prompt"
            required
            defaultValue={record.prompt}
          />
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
              value={options}
              onChange={(e) => setOptions(e.target.value)}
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

  const mentions = (
    <fieldset>
      <legend>{t(clarifying ? 'discovery.directAlsoNotify' : 'discovery.treeMention')}</legend>
      {Array.from(roster, ([id, name]) => (
        <label key={id} className={styles.check} htmlFor={`mention-${id}`}>
          <input id={`mention-${id}`} type="checkbox" name="mention" value={id} />
          {name}
        </label>
      ))}
    </fieldset>
  );
  const editFields = () => {
    if (mode === 'respondents')
      return (
        <>
          <strong>{record.prompt}</strong>
          {picker}
          {!draft && <p className={styles.meta}>{t('discovery.directAssignment')}</p>}
        </>
      );
    if (mode === 'publish')
      return (
        <>
          <p>
            {t('discovery.treeShared')} {!active && t('discovery.treePreparation')}
          </p>
          <p className={styles.meta}>{t('discovery.directVisibility')}</p>
          {drafts.map((question) => {
            const topic = topics.get(question.topicId);
            const effective = draftAudience(question, topic);
            const blocked = unavailable(effective, roster).length > 0;
            return (
              <label key={question.id} htmlFor={`draft-${question.id}`} className={styles.check}>
                <input
                  id={`draft-${question.id}`}
                  type="checkbox"
                  disabled={!active || stale || blocked}
                  checked={selected.includes(question.id)}
                  onChange={() => setSelected(toggle(selected, question.id))}
                />
                <span>
                  {question.prompt}
                  <span className={styles.meta}>
                    {topic?.title}{' '}
                    {question.parentId &&
                      t('discovery.treeUnder', {
                        prompt: byId.get(question.parentId)?.prompt,
                      })}
                  </span>
                  <strong>{audienceLabel(effective, roster, t)}</strong>
                  {blocked && <span className={styles.meta}>{t('discovery.directCorrect')}</span>}
                </span>
              </label>
            );
          })}
          {active &&
            !stale &&
            !invalid &&
            !missing &&
            audiences.length > 0 &&
            audiences.length <= 100 && <PublicationPreview audiences={audiences} roster={roster} />}
          {missing && <p role="status">{t('discovery.treeMissing')}</p>}
          {questionIds.length > 100 && <p role="alert">{t('discovery.treeLimit')}</p>}
        </>
      );
    if (mode === 'reply')
      return (
        <>
          <div className={styles.copy}>{answerBody(record, t)}</div>
          <label htmlFor="reply">
            {t('discovery.treeReply')}
            <textarea id="reply" name="text" required maxLength={20000} />
          </label>
          {mentions}
        </>
      );
    if (['clarify', 'reopen', 'retire'].includes(mode))
      return (
        <>
          <input
            type="hidden"
            name="state"
            value={{ clarify: 'clarification', reopen: 'open', retire: 'obsolete' }[mode]}
          />
          {picker}
          {clarifying && mentions}
          {mode === 'retire' && (
            <>
              {children.get(record.id)?.length > 0 && (
                <label className={styles.check} htmlFor="branch">
                  <input
                    type="checkbox"
                    name="branch"
                    id="branch"
                    checked={branch}
                    onChange={(event) => setBranch(event.target.checked)}
                  />
                  {t('discovery.treeBranch')}
                </label>
              )}
              <label htmlFor="replacement">
                {t('discovery.treeReplacement')}
                <select id="replacement" name="replacementId">
                  <option value="">{t('discovery.treeNone')}</option>
                  {replacements(sections, record, branch).map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.prompt}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label htmlFor="action-reason">
            {t('discovery.treeReason')}
            <textarea id="action-reason" required maxLength={10000} name="reason" />
          </label>
        </>
      );
    return (
      <>
        {mode === 'question' && (
          <p>
            {t('discovery.treeShared')}{' '}
            {record.parentId &&
              t('discovery.treeUnder', {
                prompt: byId.get(record.parentId)?.prompt,
              })}
          </p>
        )}
        {fields()}
        {picker}
        {mode === 'topic' && <p className={styles.meta}>{t('discovery.directDefault')}</p>}
      </>
    );
  };
  const actionLabel =
    mode === 'publish'
      ? t('discovery.treePublish', { size: questionIds.length })
      : t(key(['retire', 'reopen', 'clarify', 'reply'].includes(mode) ? mode : 'save'));

  return (
    <form onChange={onDirty} onSubmit={submit}>
      <fieldset className={styles.fields} disabled={busy}>
        {editFields()}
      </fieldset>
      {stale && (
        <p role="alert">
          {t(editor.invalidated ? 'discovery.directRecheck' : 'discovery.treeStale')}
        </p>
      )}
      {(!publishing || active) && (
        <div className={styles.confirm}>
          <button
            type="submit"
            className={styles.primary}
            disabled={
              busy ||
              stale ||
              invalid ||
              (publishing && (missing || !questionIds.length || questionIds.length > 100))
            }
          >
            {actionLabel}
          </button>
        </div>
      )}
    </form>
  );
}
ReviewEditor.propTypes = {
  editor: PropTypes.shape({
    mode: PropTypes.string,
    revision: PropTypes.number,
    eligibilityToken: PropTypes.string,
    invalidated: PropTypes.bool,
    record: PropTypes.shape({
      id: PropTypes.string,
      topicId: PropTypes.string,
      state: PropTypes.string,
      respondents: audienceType,
      defaultRespondents: audienceType,
      parentId: PropTypes.string,
      type: PropTypes.string,
      options: PropTypes.arrayOf(PropTypes.string),
      position: PropTypes.number,
      title: PropTypes.string,
      introduction: PropTypes.string,
      prompt: PropTypes.string,
    }),
  }).isRequired,
  tree: PropTypes.shape({
    sections: PropTypes.arrayOf(PropTypes.shape({})),
    children: PropTypes.instanceOf(Map),
    roots: PropTypes.instanceOf(Map),
    byId: PropTypes.instanceOf(Map),
  }).isRequired,
  drafts: PropTypes.arrayOf(PropTypes.shape({})).isRequired,
  execute: PropTypes.func.isRequired,
  setError: PropTypes.func.isRequired,
  onDirty: PropTypes.func.isRequired,
};
