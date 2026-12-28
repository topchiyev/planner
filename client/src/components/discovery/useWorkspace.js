import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router';

import selectors from '../../selectors';
import { useDiscovery } from './useDiscovery';
import { buildTree, isLive, liveQueue, questionSteps, unansweredIds } from './tree';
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
  const unanswered = useMemo(() => unansweredIds(queue, answers, userId), [queue, answers, userId]);
  const personal = item.status === 'active' && item.isMember;
  const automatic = questionId === null;
  const resume = automatic && tab === 'interview' && personal && queue.length > 0;
  const { id, loading, error, retry } = useResume(resume, location, userId, queue);

  // A concurrent first question must not replace the empty Review editor.
  const [deferReview, setDeferReview] = useState(false);
  let selected = tree.byId.get(questionId);
  if (automatic && tab === 'questions' && !deferReview) selected = reviewStart(tree, queue);
  if (automatic && tab === 'interview' && !loading && !error) {
    selected = personal ? tree.byId.get(id || unanswered.values().next().value) : queue[0];
  }
  if (selected && tab !== 'questions' && !isLive(selected)) selected = null;
  // A remembered question is not a prerequisite for editing an unrelated document.
  const missing = (tab === 'questions' || tab === 'interview') && !automatic && !selected;
  const retiredId = missing && tree.byId.has(questionId) ? questionId : null;
  const caughtUp = resume && !loading && !error && !selected;
  const liveId = selected && isLive(selected) ? selected.id : null;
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
    queue,
    ...questionSteps(queue, selected, unanswered),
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
