import React, {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSelector } from 'react-redux';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';

import socket from '../../api/socket';
import discoveryQuery from '../../api/discovery-query';
import http from '../../api/http';
import selectors from '../../selectors';
import Config from '../../constants/Config';
import useLeaveGuard from './useLeaveGuard';

const Context = createContext(null);
export const useDiscovery = () => useContext(Context);

// Review unmounts while access is being checked. Guard only the local input;
// no cached evidence or authority to submit survives that interruption.
export function ReviewRecoveryGuard({ pendingDrafts }) {
  const [discarded, setDiscarded] = useState(false);
  useLeaveGuard({
    dirty: !discarded && pendingDrafts.has('review'),
    onDiscard: () => {
      pendingDrafts.delete('review');
      setDiscarded(true);
    },
  });
  return null;
}

ReviewRecoveryGuard.propTypes = { pendingDrafts: PropTypes.instanceOf(Map).isRequired };

export function DiscoveryProvider({ id, pendingDrafts, roleDraft, setRoleDraft, children }) {
  const [t] = useTranslation();
  const token = useSelector(selectors.selectAccessToken);
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const root = `/discoveries/${id}`;
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const generation = useRef(0);

  const mounted = useRef(false);
  const rejectUnauthorized = useCallback(
    (err) => {
      if (mounted.current && (err?.code === 'E_UNAUTHORIZED' || err?.status === 401)) {
        generation.current += 1;
        pendingDrafts.clear();
        setRoleDraft(null);
        setState(null);
        setError(err);
      }
      throw err;
    },
    [pendingDrafts, setRoleDraft],
  );

  const request = useCallback(
    (method, path, data) => {
      // Sails otherwise queues requests for replay before reauthorization.
      if (!mounted.current || !socket.isConnected()) return Promise.reject(new Error('Offline'));
      const response =
        method === 'get'
          ? socket.get(discoveryQuery(path, data), {}, headers)
          : socket[method](path, data, headers);
      return response.catch(rejectUnauthorized);
    },
    [headers, rejectUnauthorized],
  );
  const refresh = useCallback(async () => {
    generation.current += 1;
    const stamp = generation.current;
    try {
      const data = await request('get', root);
      if (stamp === generation.current) {
        if (!data.item.isMember) pendingDrafts.clear();
        // Permission changes can invalidate history without changing the Discovery revision.
        setState({ ...data, readGeneration: stamp });
        setError(null);
      }
    } catch (err) {
      if (stamp === generation.current) {
        if ([401, 403, 404].includes(err?.status)) {
          pendingDrafts.clear();
          setRoleDraft(null);
        }
        setState(null);
        setError(err || true);
      }
    }
  }, [request, root, pendingDrafts, setRoleDraft]);
  useLayoutEffect(() => {
    mounted.current = true;
    refresh();
    socket.on('discoveryUpdate', refresh);
    socket.on('connect', refresh);
    return () => {
      mounted.current = false;
      generation.current += 1;
      socket.off('discoveryUpdate', refresh);
      socket.off('connect', refresh);
    };
  }, [refresh]);

  const revision = state?.item.revision;
  const run = useCallback(
    async (action, data, expectedRevision = revision) => {
      setBusy(true);
      try {
        const response = await request('post', `${root}/commands`, {
          action,
          data,
          expectedRevision,
        });
        await refresh();
        return response.result;
      } catch (err) {
        if (
          action === 'setMemberRoleDescription' &&
          [403, 404].includes(err?.status) &&
          roleDraft?.userId === data.userId &&
          roleDraft.revision === expectedRevision
        ) {
          setRoleDraft((current) => (current === roleDraft ? null : current));
        }
        if ([403, 404, 409].includes(err?.status)) await refresh();
        throw err;
      } finally {
        setBusy(false);
      }
    },
    [request, root, revision, refresh, roleDraft, setRoleDraft],
  );
  const upload = useCallback(
    async (file, questionId) => {
      const data = { expectedRevision: revision, ...(questionId && { questionId }), file };
      const { item } = await http.post(`${root}/files`, data, headers).catch(rejectUnauthorized);
      if (!questionId) await refresh();
      return item;
    },
    [headers, root, revision, refresh, rejectUnauthorized],
  );
  const download = useCallback(
    async (path, filename) => {
      const response = await fetch(`${Config.BASE_PATH}/api${path}`, {
        headers,
        credentials: 'include',
      });
      if (response.status === 401) rejectUnauthorized(response);
      if (!response.ok) throw new Error(t('discovery.unavailable'));
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
    [headers, t, rejectUnauthorized],
  );
  const value = useMemo(
    () => ({
      state,
      run,
      request,
      refresh,
      download,
      upload,
      busy,
      error,
      pendingDrafts,
      roleDraft,
      setRoleDraft,
    }),
    [
      state,
      run,
      request,
      refresh,
      download,
      upload,
      busy,
      error,
      pendingDrafts,
      roleDraft,
      setRoleDraft,
    ],
  );
  if (!state) {
    return (
      <>
        <ReviewRecoveryGuard pendingDrafts={pendingDrafts} />
        {error ? (
          <p role="alert">
            {t('discovery.unavailable')}{' '}
            <button type="button" onClick={refresh}>
              {t('discovery.retryDiscovery')}
            </button>
          </p>
        ) : (
          <p role="status">{t('discovery.reportLoading')}</p>
        )}
      </>
    );
  }
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

DiscoveryProvider.propTypes = {
  id: PropTypes.string.isRequired,
  pendingDrafts: PropTypes.instanceOf(Map).isRequired,
  roleDraft: PropTypes.shape({
    userId: PropTypes.string,
    revision: PropTypes.number,
    text: PropTypes.string,
  }),
  setRoleDraft: PropTypes.func,
  children: PropTypes.node.isRequired,
};
DiscoveryProvider.defaultProps = { roleDraft: null, setRoleDraft: () => {} };

// Keyed by account and Discovery above the socket boundary. A manager need not
// be a member, so their unsaved text must outlive member-only draft cleanup.
export function DiscoverySession({ id, children }) {
  const disconnected = useSelector(selectors.selectIsSocketDisconnected);
  const [pendingDrafts] = useState(() => new Map());
  const [roleDraft, setRoleDraft] = useState(null);
  useLeaveGuard({ dirty: !!roleDraft, onDiscard: () => setRoleDraft(null) });
  if (disconnected) return <ReviewRecoveryGuard pendingDrafts={pendingDrafts} />;
  return (
    <DiscoveryProvider
      id={id}
      pendingDrafts={pendingDrafts}
      roleDraft={roleDraft}
      setRoleDraft={setRoleDraft}
    >
      {children}
    </DiscoveryProvider>
  );
}

DiscoverySession.propTypes = {
  id: PropTypes.string.isRequired,
  children: PropTypes.node.isRequired,
};
