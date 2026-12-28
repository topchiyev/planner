import { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';

import socket from '../../api/socket';
import selectors from '../../selectors';
import { inboxPath, markRead } from './inbox';

const empty = { items: [], failed: false };

export default function useDiscoveryInbox() {
  const token = useSelector(selectors.selectAccessToken);
  const [state, setState] = useState(empty);
  const sequence = useRef(0);
  const activeToken = useRef(token);

  const refresh = useCallback(async () => {
    if (!token || token !== activeToken.current) return;
    const request = sequence.current + 1;
    sequence.current = request;
    try {
      const { items } = await socket.get(inboxPath, undefined, {
        Authorization: `Bearer ${token}`,
      });
      if (request === sequence.current) setState({ token, items, failed: false });
    } catch {
      if (request === sequence.current) setState({ token, items: [], failed: true });
    }
  }, [token]);

  useEffect(() => {
    activeToken.current = token;
    const clear = () => {
      sequence.current += 1;
      setState(empty);
    };
    const invalidate = () => {
      clear();
      refresh();
    };
    socket.on('discoveryUpdate', invalidate);
    socket.on('disconnect', clear);
    socket.on('reconnect', invalidate);
    window.addEventListener('focus', refresh);
    refresh();
    return () => {
      activeToken.current = null;
      sequence.current += 1;
      socket.off('discoveryUpdate', invalidate);
      socket.off('disconnect', clear);
      socket.off('reconnect', invalidate);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh, token]);

  const read = useCallback(
    async (group) => {
      try {
        await markRead(socket, { Authorization: `Bearer ${token}` }, group);
        // A concurrent invalidation may have fetched before the POST committed.
        refresh();
      } catch {
        setState((current) => (current.token === token ? { ...current, failed: true } : current));
      }
    },
    [token, refresh],
  );

  const { items, failed } = state.token === token ? state : empty;
  return { items, failed, refresh, read };
}
