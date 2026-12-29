import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router';

import selectors from '../../selectors';
import { useDiscovery } from './useDiscovery';
import { answerScopes, buildTree, isLive, liveQueue, questionSteps } from './tree';
import { resumeQuestion, reviewStart, workspaceRoute, workspaceSearch } from './selection';

function useResume(enabled, location, userId, queue) {
  const { state, request, pendingDrafts, refresh } = useDiscovery();
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const path = `/discoveries/${state.item.id}/drafts`;
  const pending = enabled && queue.find(({ id }) => pendingDrafts.get(`${path}/${id}`)?.draft);
  // Each provider read is a new authorization generation, even at the same revision.
  const { readGeneration, item } = state;
  const entry = useMemo(
    () => ({ location, id: item.id, userId, attempt }),
    [location, item.id, userId, attempt],
  );
  const scope = useMemo(() => ({ entry, readGeneration }), [entry, readGeneration]);
  const lookup = enabled && !pending;
  // A denial triggers refresh itself. Don't loop if the refreshed workspace still looks writable.
  const denied = Boolean(result?.denied && result.scope.entry === entry);
  useLayoutEffect(() => {
    if (!lookup) {
      setResult(null);
      return undefined;
    }
    if (denied) return undefined;
    let cancelled = false;
    resumeQuestion(request, path, queue, () => cancelled).then(
      (id) => {
        if (!cancelled) setResult({ scope, id });
      },
      (err) => {
        if (cancelled) return;
        const revoked = [401, 403, 404].includes(err?.status);
        setResult({ scope, error: true, denied: revoked });
        if (revoked) {
          pendingDrafts.clear();
          refresh();
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [scope, lookup, denied, request, path, queue, pendingDrafts, refresh]);

  const current = result?.scope === scope ? result : null;
  return {
    id: pending?.id || current?.id,
    loading: lookup && !current && !denied,
    error: Boolean(lookup && (current?.error || denied)),
    retry,
  };
}

export default function useWorkspace() {
  const { state } = useDiscovery();
  const { item, topics, questions, answers } = state;
  const userId = useSelector(selectors.selectCurrentUserId);
  const location = useLocation();
  const go = useNavigate();
  const { tab, panel, questionId } = workspaceRoute(location.search, item);
  const tree = useMemo(() => buildTree(topics, questions), [topics, questions]);
  const queue = useMemo(() => liveQueue(tree), [tree]);
  const personal = item.status === 'active' && item.isMember;
  const scopes = useMemo(
    () => answerScopes(queue, answers, userId, personal),
    [queue, answers, userId, personal],
  );
  const automatic = questionId === null;
  const resume = automatic && tab === 'interview' && personal && queue.length > 0;
  const { id, loading, error, retry } = useResume(resume, location, userId, queue);

  // A concurrent first question must not replace the empty Review editor.
  const [deferReview, setDeferReview] = useState(false);
  let selected = tree.byId.get(questionId);
  if (automatic && tab === 'questions' && !deferReview) selected = reviewStart(tree, queue);
  if (automatic && tab === 'interview' && !loading && !error) {
    const start =
      id || scopes.pending.values().next().value || scopes.invitations.values().next().value;
    selected = personal ? tree.byId.get(start) : queue[0];
  }
  if (selected && tab !== 'questions' && !isLive(selected)) selected = null;
  // A remembered question is not a prerequisite for editing an unrelated document.
  const missing = (tab === 'questions' || tab === 'interview') && !automatic && !selected;
  const retiredId = missing && tree.byId.has(questionId) ? questionId : null;
  const caughtUp = resume && !loading && !error && !selected;
  const liveId = selected && isLive(selected) ? selected.id : null;

  // Filtering isn't navigation. Only a new route (including Back/Forward), not a
  // refreshed roster or question, may reset a filter hiding the explicit target.
  const [filter, setFilter] = useState({ key: location.key, scope: 'all' });
  const setScope = (scope) => setFilter({ key: location.key, scope });
  const { scope } = filter;
  const matches = scopes[scope];
  if (filter.key !== location.key) {
    setScope(tab === 'interview' && matches?.has(questionId) ? scope : 'all');
  }
  const scopedQueue = useMemo(
    () => (matches ? queue.filter((q) => matches.has(q.id)) : queue),
    [queue, matches],
  );
  const steps =
    matches && liveId && !matches.has(liveId)
      ? questionSteps(queue, selected, scopes.unfinished, matches)
      : questionSteps(scopedQueue, selected, scopes.unfinished);
  const navigate = useCallback(
    (destination, question, view) => {
      const target = question === undefined ? liveId : question;
      const search = workspaceSearch(location.search, destination, target, view);
      if (search !== location.search) go({ pathname: location.pathname, search });
    },
    [go, location, liveId],
  );

  // Pin automatic landings by ID before later reads can reorder or resolve questions.
  useEffect(() => {
    if (!automatic || !selected) return;
    const search = workspaceSearch(location.search, tab, selected?.id, panel);
    if (search !== location.search) {
      go(
        { pathname: location.pathname, search, hash: location.hash },
        { replace: true, state: location.state },
      );
    }
  }, [automatic, selected, location, go, tab, panel]);

  return {
    tab,
    panel,
    selected: selected || null,
    tree,
    queue: scopedQueue,
    scope,
    setScope,
    matches,
    pendingIds: scopes.pending,
    pendingCount: scopes.pending.size,
    invitationCount: scopes.invitations.size,
    ...steps,
    loading,
    error,
    retry,
    navigate,
    caughtUp,
    missing,
    retiredId,
    setDeferReview,
  };
}
