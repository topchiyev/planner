import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import PropTypes from 'prop-types';
import {
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock3,
  CircleDashed,
  Circle,
  Search,
  X,
  CircleDot,
  AlertCircle,
} from 'lucide-react';

import { useDiscovery } from './useDiscovery';
import { isLive } from './tree';
import styles from './Workspace.module.scss';

const stateIcon = (q, active) => {
  if (q.needsReview) return AlertCircle;
  if (q.state === 'resolved') return CircleCheck;
  if (!isLive(q)) return CircleDashed;
  return active ? CircleDot : Circle;
};

function QuestionOutline({ workspace, onChoose, mobile }) {
  const [t] = useTranslation();
  const {
    state: { progress },
  } = useDiscovery();
  const { selected, tab, tree, scope, setScope, matches, pendingCount, invitationCount } =
    workspace;
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(mobile);
  const [folded, setFolded] = useState(
    () =>
      new Set(
        tree.sections
          .slice(2)
          .filter(({ topic }) => topic.id !== selected?.topicId)
          .map(({ topic }) => topic.id),
      ),
  );
  const searchInput = useRef(null);
  const searchToggle = useRef(null);
  useEffect(() => {
    if (searchOpen && !mobile) searchInput.current?.focus();
  }, [searchOpen, mobile]);
  const current = useRef(null);
  const query = search.trim().toLocaleLowerCase();
  useEffect(() => {
    setFolded((before) => {
      if (!before.has(selected?.topicId)) return before;
      const after = new Set(before);
      after.delete(selected.topicId);
      return after;
    });
  }, [selected?.id, selected?.topicId]);
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' });
  }, [selected?.id, folded]);
  const toggle = (id) => {
    const next = new Set(folded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setFolded(next);
  };
  const sections = tree.sections.map(({ topic, rows, total, resolved }) => {
    const visible = rows.filter(
      ({ q }) =>
        (tab === 'questions' || isLive(q)) &&
        (!matches || matches.has(q.id)) &&
        (!query ||
          [topic.title, q.prompt].some((text) => text.toLocaleLowerCase().includes(query))),
    );
    if (!visible.length && (query || tab !== 'questions')) return null;
    const expanded = !!query || !folded.has(topic.id);
    const Chevron = expanded ? ChevronDown : ChevronRight;
    return (
      <div key={topic.id} className={styles.group}>
        <button
          type="button"
          className={styles.topic}
          onClick={() => toggle(topic.id)}
          aria-expanded={expanded}
          disabled={!!query}
        >
          <Chevron size={15} aria-hidden />
          <span>{topic.title}</span>
          <small>
            {resolved}/{total}
          </small>
        </button>
        {expanded &&
          visible.map(({ q, depth }) => {
            const active = selected?.id === q.id && (tab === 'interview' || tab === 'questions');
            const Marker = stateIcon(q, active);
            return (
              <button
                type="button"
                key={q.id}
                ref={active ? current : null}
                className={styles.question}
                style={{ '--nest': Math.min(depth, 4) }}
                aria-current={active ? 'true' : undefined}
                title={q.prompt}
                onClick={() => {
                  setSearch('');
                  if (!mobile) setSearchOpen(false);
                  onChoose(q.id);
                }}
              >
                <Marker
                  size={active || q.state === 'resolved' || q.needsReview ? 16 : 12}
                  className={q.needsReview ? styles.flag : undefined}
                  aria-label={
                    q.needsReview
                      ? t('discovery.treeReview')
                      : t(`discovery.tree${q.state[0].toUpperCase()}${q.state.slice(1)}`)
                  }
                  role="img"
                />
                <span>{q.prompt}</span>
                {scope === 'mine' && workspace.pendingIds.has(q.id) && (
                  <Clock3
                    className={styles.requested}
                    size={15}
                    aria-label={t('discovery.scopePending')}
                    role="img"
                  />
                )}
              </button>
            );
          })}
      </div>
    );
  });
  const emptyLabel = query ? 'discovery.noMatches' : 'discovery.interviewEmpty';
  const Find = searchOpen ? X : Search;
  const title = searchOpen ? t('discovery.treeClose') : t('discovery.findQuestion');
  return (
    <div className={styles.outline}>
      {!mobile && (
        <div className={styles.bar}>
          <h2>{t('discovery.outlineTitle')}</h2>
          <button
            type="button"
            className={styles.icon}
            onClick={() => {
              setSearch('');
              setSearchOpen(!searchOpen);
            }}
            ref={searchToggle}
            aria-expanded={searchOpen}
            aria-label={title}
            title={title}
          >
            <Find size={18} />
          </button>
        </div>
      )}
      <div className={styles.progress}>
        {progress ? t('discovery.treeProgress', progress) : '—'}
        {progress && (
          <div>
            <span
              style={{
                width: progress.total ? `${(100 * progress.resolved) / progress.total}%` : 0,
              }}
            />
          </div>
        )}
      </div>
      {tab === 'interview' && (
        <div className={styles.filters}>
          <div className={styles.scopes} role="group" aria-label={t('discovery.scopeLabel')}>
            {['all', 'mine', 'everyone'].map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={scope === value}
                onClick={() => setScope(value)}
              >
                {t(`discovery.scope_${value}`)}
              </button>
            ))}
          </div>
          <div role="status">
            {t('discovery.scopeCounts', {
              pending: pendingCount,
              invitations: invitationCount,
            })}
          </div>
        </div>
      )}
      {searchOpen && (
        <input
          type="search"
          className={styles.search}
          ref={searchInput}
          placeholder={t('discovery.findQuestion')}
          aria-label={t('discovery.findQuestion')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !mobile) {
              setSearchOpen(false);
              setSearch('');
              searchToggle.current?.focus();
            }
          }}
        />
      )}
      {sections.some(Boolean) ? (
        sections
      ) : (
        <p role="status">{t(matches?.size === 0 ? 'discovery.scopeEmpty' : emptyLabel)}</p>
      )}
    </div>
  );
}

QuestionOutline.propTypes = {
  workspace: PropTypes.shape({
    tab: PropTypes.string.isRequired,
    scope: PropTypes.string.isRequired,
    setScope: PropTypes.func.isRequired,
    matches: PropTypes.instanceOf(Set),
    pendingIds: PropTypes.instanceOf(Set).isRequired,
    pendingCount: PropTypes.number.isRequired,
    invitationCount: PropTypes.number.isRequired,
    tree: PropTypes.shape({
      sections: PropTypes.arrayOf(
        PropTypes.shape({ topic: PropTypes.shape({ id: PropTypes.string.isRequired }) }),
      ).isRequired,
    }).isRequired,
    selected: PropTypes.shape({
      id: PropTypes.string,
      topicId: PropTypes.string,
    }),
  }).isRequired,
  onChoose: PropTypes.func.isRequired,
  mobile: PropTypes.bool,
};
QuestionOutline.defaultProps = { mobile: false };

export default QuestionOutline;
