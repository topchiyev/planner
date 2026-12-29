import React, {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import PropTypes from 'prop-types';
import { useSelector } from 'react-redux';
import { useLocation } from 'react-router';

import selectors from '../../../selectors';
import socket from '../../../api/socket';
import { listProjectTabs, moveProjectTab } from '../../../api/project-tabs';

const Context = createContext(null);
const CreationDrafts = createContext(null);
export const useCreationDrafts = () => useContext(CreationDrafts);
const unknown = { items: null, loading: true, error: null };

const inactive = { ...unknown, refresh: () => {}, move: async () => false };

export function ProjectTabsProvider({ children }) {
  const projectId = useSelector(selectors.selectDiscoveryProjectId);
  const userId = useSelector(selectors.selectCurrentUserId);
  const token = useSelector(selectors.selectAccessToken);
  const disconnected = useSelector(selectors.selectIsSocketDisconnected);
  const manager = useSelector(selectors.selectIsCurrentUserManagerForCurrentProject);
  // A disconnect can temporarily remove the Discovery parent and the entire
  // strip. Keep submitted text only for this account, session and history entry.
  const { key } = useLocation();
  const [drafts] = useState(() => new Map());
  useLayoutEffect(() => () => drafts.clear(), [drafts, userId, token, key]);
  useLayoutEffect(() => {
    if (projectId && !disconnected && !manager) drafts.clear();
  }, [drafts, projectId, disconnected, manager]);
  const role = useSelector((state) => selectors.selectCurrentUser(state)?.role);
  const changes = useSelector((state) => state.projectTabChanges);
  const invalidated = useRef(changes.invalidated);
  const scope = useMemo(
    () =>
      projectId && userId && token && !disconnected
        ? { projectId, token, userId, manager, role }
        : null,
    [projectId, token, userId, disconnected, manager, role],
  );
  const active = useRef(null);
  const sequence = useRef(0);
  const [result, setResult] = useState(unknown);
  // A project landing can mount in the same render as a deletion. Do not
  // select a cached tab before the layout effect has cleared the old order.
  const current =
    scope && result.scope === scope && invalidated.current === changes.invalidated
      ? result
      : unknown;

  const refresh = useCallback(async () => {
    if (!scope || scope !== active.current || !socket.isConnected()) return;
    sequence.current += 1;
    const stamp = sequence.current;
    setResult((previous) => (previous.error ? unknown : previous));
    try {
      const { items, revision } = await listProjectTabs(scope.projectId, scope.token);
      if (stamp === sequence.current) {
        setResult({ scope, items, revision, loading: false, error: null });
      }
    } catch (error) {
      if (stamp === sequence.current) {
        setResult({ scope, items: null, loading: false, error: error || true });
      }
    }
  }, [scope]);

  useLayoutEffect(() => {
    setResult(unknown);
    if (!scope) return undefined;
    active.current = scope;
    const clear = () => {
      sequence.current += 1;
      setResult(unknown);
    };
    const invalidate = () => {
      clear();
      refresh();
    };
    const onOrder = (event) => {
      if (event.projectId === scope.projectId) refresh();
    };
    socket.on('projectTabsUpdate', onOrder);
    socket.on('disconnect', clear);
    socket.on('connect', invalidate);
    return () => {
      active.current = null;
      sequence.current += 1;
      socket.off('projectTabsUpdate', onOrder);
      socket.off('disconnect', clear);
      socket.off('connect', invalidate);
    };
  }, [scope, refresh]);

  useLayoutEffect(() => {
    if (changes.invalidated !== invalidated.current) {
      invalidated.current = changes.invalidated;
      sequence.current += 1;
      setResult(unknown);
    }
    refresh();
  }, [refresh, changes]);

  const { revision } = current;
  const move = useCallback(
    async (item, before) => {
      if (
        !scope?.manager ||
        scope !== active.current ||
        !Number.isSafeInteger(revision) ||
        !socket.isConnected()
      ) {
        return false;
      }
      sequence.current += 1;
      const stamp = sequence.current;
      try {
        const data = await moveProjectTab(scope.projectId, scope.token, item, before, revision);
        if (scope !== active.current) return false;
        if (stamp === sequence.current) {
          setResult({
            scope,
            items: data.items,
            revision: data.revision,
            loading: false,
            error: null,
          });
        } else {
          // A socket invalidation raced the write. Read after both commits.
          await refresh();
        }
        return true;
      } catch {
        await refresh();
        return false;
      }
    },
    [scope, revision, refresh],
  );

  const value = useMemo(
    () => ({
      projectId,
      items: current.items,
      loading: current.loading,
      error: current.error,
      revision,
      refresh,
      move,
    }),
    [projectId, current, revision, refresh, move],
  );
  return React.createElement(
    Context.Provider,
    { value },
    React.createElement(CreationDrafts.Provider, { value: drafts }, children),
  );
}

ProjectTabsProvider.propTypes = { children: PropTypes.node.isRequired };

export default function useProjectTabs(projectId) {
  const tabs = useContext(Context);
  return tabs.projectId === projectId ? tabs : inactive;
}
