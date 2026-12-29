import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  BookOpen,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Ellipsis,
  FileText,
  FolderOpen,
  History,
  Layers,
  Link2,
  Menu,
  PencilLine,
  Search,
  Settings2,
  Users,
} from 'lucide-react';

import { useDiscovery } from './useDiscovery';
import useWorkspace from './useWorkspace';
import WorkspaceDialog from './WorkspaceDialog';
import DiscoverySwitcher from './DiscoverySwitcher';
import QuestionOutline from './QuestionOutline';
import Questions from './Questions';
import Interview from './Interview';
import Knowledge from './Knowledge';
import Overview from './Overview';
import '@fontsource-variable/source-serif-4/index.css';
import styles from './Workspace.module.scss';

const tabs = [
  ['interview', PencilLine],
  ['questions', ClipboardCheck],
  ['knowledge', BookOpen],
];
const panels = [
  ['brief', 'menuBrief', BookOpenText],
  ['people', 'participants', Users],
  ['sources', 'menuSources', FolderOpen],
  ['links', 'linkedCards', Link2],
  ['history', 'menuHistory', History],
  ['settings', 'menuSettings', Settings2],
];
const views = {
  questions: Questions,
  interview: Interview,
  knowledge: Knowledge,
  overview: Overview,
};

function Workspace() {
  const [t] = useTranslation();
  const {
    state: { item, members, progress, topics },
  } = useDiscovery();
  const workspace = useWorkspace();
  const {
    tab,
    panel,
    selected,
    queue,
    scope,
    setScope,
    tree,
    previous,
    next,
    loading,
    error,
    missing,
    caughtUp,
    navigate,
  } = workspace;
  const [popup, setPopup] = useState(null);
  const content = useRef(null);
  const entered = useRef(false);
  const more = t('discovery.workspaceMore');
  const View = views[tab];
  const focused = tab === 'interview' || tab === 'questions';
  const focusedId = focused ? selected?.id : null;
  const review = tab === 'questions';
  const topic = topics.find((entry) => entry.id === selected?.topicId);
  const position = queue.findIndex((q) => q.id === selected?.id);
  const parents = [];
  if (focused && selected) {
    for (
      let ancestor = tree.byId.get(selected.parentId);
      ancestor;
      ancestor = tree.byId.get(ancestor.parentId)
    ) {
      parents.push(ancestor);
    }
  }

  useLayoutEffect(() => {
    setPopup(null);
    const root = content.current;
    root.scrollTop = 0;
    if (loading) return;
    if (entered.current) {
      (root.querySelector('h1[tabindex], h3[tabindex]') || root).focus({ preventScroll: true });
    }
    entered.current = true;
  }, [tab, panel, focusedId, loading]);

  const choose = (id) => {
    setPopup(null);
    navigate(review ? 'questions' : 'interview', id);
  };
  const showPanel = (key) => {
    setPopup(null);
    navigate(['sources', 'history'].includes(key) ? 'knowledge' : 'overview', undefined, key);
  };
  const browse = () => setPopup('outline');
  const previousLabel = t('discovery.interviewPrevious');
  const nextLabel = t('discovery.interviewNext');
  const task = (name) => navigate(name);
  const status = item.status !== 'active' ? t(`discovery.status_${item.status}`) : '';
  const landing = item.status === 'active' ? 'interview' : 'questions';
  const secondary = tab === 'overview' || (tab === 'knowledge' && !!panel);
  return (
    <div className={styles.workspace}>
      <aside className={styles.rail} aria-label={t('discovery.outlineTitle')}>
        <QuestionOutline workspace={workspace} onChoose={choose} />
        <div className={styles.landscape} aria-hidden="true" />
      </aside>
      <div className={styles.column}>
        <nav className={styles.tabs} aria-label={item.title}>
          {tabs.map(([name, Icon]) => (
            <button
              key={name}
              type="button"
              className={styles.tab}
              aria-current={name === tab ? 'page' : undefined}
              onClick={() => task(name)}
            >
              <Icon size={18} aria-hidden />
              {t(`discovery.tab_${name}`)}
              {name === 'questions' && !!progress?.review && (
                <span className={styles.count} title={t('discovery.treeReview')}>
                  {progress.review}
                </span>
              )}
            </button>
          ))}
          <div className={styles.tools}>
            {!!members.length && (
              <button
                type="button"
                className={styles.members}
                title={t('discovery.participants')}
                aria-label={t('discovery.participants')}
                onClick={() => showPanel('people')}
              >
                {members.slice(0, 4).map(({ id, name }) => (
                  <span key={id} title={name || t('discovery.directUnavailable')}>
                    {(name || '?')
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0])
                      .join('')
                      .toLocaleUpperCase()}
                  </span>
                ))}
                {members.length > 4 && <span>+{members.length - 4}</span>}
              </button>
            )}
            <button
              type="button"
              className={styles.icon}
              onClick={() => setPopup('more')}
              aria-haspopup="dialog"
              title={more}
              aria-label={more}
            >
              <Ellipsis size={20} />
            </button>
          </div>
        </nav>
        <div className={styles.content} ref={content} tabIndex={-1}>
          <div className={styles.reading}>
            {secondary && (
              <button
                type="button"
                className={styles.back}
                onClick={() => task(tab === 'knowledge' ? 'knowledge' : landing)}
              >
                <ArrowLeft size={16} />
                {t('discovery.backWorkspace')}
              </button>
            )}
            {(status || !item.isMember) && (
              <div className={styles.status}>
                {status || t(item.isManager ? 'discovery.notParticipating' : 'discovery.readOnly')}
                {!item.isMember && item.isManager && (
                  <button type="button" className={styles.link} onClick={() => showPanel('people')}>
                    {t('discovery.joinDiscovery')}
                  </button>
                )}
              </div>
            )}
            {focused && (
              <div className={styles.navigation}>
                <button
                  type="button"
                  className={styles.mobile}
                  onClick={browse}
                  aria-haspopup="dialog"
                >
                  <Menu size={18} />
                  {t('discovery.outlineTitle')}
                </button>
                <span className={styles.context}>
                  <Layers size={17} />
                  {topic?.title || t('discovery.outlineTitle')}
                </span>
                {!!selected && (
                  <div className={styles.step}>
                    {position >= 0 && (
                      <span>
                        {t('discovery.stepPosition', {
                          number: position + 1,
                          total: queue.length,
                        })}
                      </span>
                    )}
                    <button
                      className={styles.icon}
                      type="button"
                      disabled={!previous}
                      title={previousLabel}
                      aria-label={previousLabel}
                      onClick={() => choose(previous)}
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <button
                      className={styles.icon}
                      type="button"
                      disabled={!next}
                      title={nextLabel}
                      aria-label={nextLabel}
                      onClick={() => choose(next)}
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>
                )}
              </div>
            )}
            {tab === 'interview' && scope !== 'all' && (
              <div className={styles.scopeNotice}>
                <span role="status">
                  {t(`discovery.scope_${scope}`)}
                  {selected && position < 0 && ` · ${t('discovery.scopeOutside')}`}
                  {!queue.length && ` · ${t('discovery.scopeEmpty')}`}
                </span>
                <button
                  type="button"
                  className={styles.link}
                  onClick={() => {
                    setScope('all');
                    (content.current.querySelector('h1') || content.current).focus();
                  }}
                >
                  {t('discovery.scopeShowAll')}
                </button>
              </div>
            )}
            {focused && !!selected && !missing && (
              <>
                {!!parents.length && (
                  <details className={styles.parents}>
                    <summary>{parents[0].prompt}</summary>
                    {parents.reverse().map((ancestor) => (
                      <p key={ancestor.id}>
                        {ancestor.state === 'obsolete' && `${t('discovery.treeObsolete')} · `}
                        {ancestor.prompt}
                      </p>
                    ))}
                  </details>
                )}
                <h1 className={styles.prompt} tabIndex={-1}>
                  {selected.prompt}
                </h1>
                {topic?.introduction && <p className={styles.intro}>{topic.introduction}</p>}
              </>
            )}
            {loading && <p role="status">{t('discovery.reportLoading')}</p>}
            {error && (
              <div role="alert">
                {t('discovery.resumeFailed')}{' '}
                <button type="button" className={styles.link} onClick={workspace.retry}>
                  {t('discovery.retryDiscovery')}
                </button>
              </div>
            )}
            {missing && (
              <div role="alert">
                {t('discovery.questionUnavailable')}{' '}
                <button
                  className={styles.link}
                  type="button"
                  onClick={() => navigate('questions', workspace.retiredId)}
                >
                  {t('discovery.tab_questions')}
                </button>
              </div>
            )}
            {!loading &&
              !error &&
              !missing &&
              (tab === 'interview' && !selected ? (
                <div className={styles.empty}>
                  <FileText size={28} />
                  <h1 tabIndex={-1}>
                    {t(caughtUp ? 'discovery.scopeCaughtUp' : 'discovery.interviewEmpty')}
                  </h1>
                  <button
                    type="button"
                    className={styles.link}
                    onClick={caughtUp ? browse : () => navigate('questions', null)}
                  >
                    {t(caughtUp ? 'discovery.outlineTitle' : 'discovery.tab_questions')}
                  </button>
                </div>
              ) : (
                <View key={String(item.isMember)} workspace={workspace} />
              ))}
          </div>
        </div>
      </div>
      {popup === 'switch' && <DiscoverySwitcher onClose={() => setPopup(null)} />}
      {popup && popup !== 'switch' && (
        <WorkspaceDialog
          title={popup === 'more' ? more : t('discovery.outlineTitle')}
          onClose={() => setPopup(null)}
        >
          {popup === 'more' ? (
            <>
              <button
                type="button"
                className={styles.option}
                aria-haspopup="dialog"
                onClick={() => setPopup('switch')}
              >
                <Search size={18} />
                {t('discovery.switchDiscovery')}
              </button>
              {panels.map(
                ([key, label, Icon]) =>
                  (key !== 'settings' || item.isManager) && (
                    <button
                      type="button"
                      key={key}
                      className={styles.option}
                      onClick={() => showPanel(key)}
                    >
                      <Icon size={18} />
                      {t(`discovery.${label}`)}
                    </button>
                  ),
              )}
            </>
          ) : (
            <QuestionOutline mobile workspace={workspace} onChoose={choose} />
          )}
        </WorkspaceDialog>
      )}
    </div>
  );
}
export default Workspace;
