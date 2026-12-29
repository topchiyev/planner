import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import history from '../../history';
import { getAccessToken } from '../../utils/access-token-storage';

// history 5 calls every blocker, so editors share one decision and one retry.
const editors = new Set();
let stopBlocking;

// Opening a creation form must not discard the current editor (even if the
// manager later cancels). Recheck before writing, excluding the form itself.
export function canStartCreation(form) {
  const active = Array.from(editors).filter((editor) => editor !== form);
  if (!active.length) return true;
  const { t } = active[0].current;
  // eslint-disable-next-line no-alert
  window.alert(
    active.some((editor) => editor.current.busy)
      ? t('discovery.guardBusy')
      : t('discovery.finishBeforeCreate', {
          defaultValue: 'Save or discard your changes before creating a board or discovery.',
        }),
  );
  return false;
}

function canLeave() {
  const active = Array.from(editors, (editor) => editor.current);
  const { t } = active[0];
  if (active.some(({ busy }) => busy)) {
    // eslint-disable-next-line no-alert
    window.alert(t('discovery.guardBusy'));
    return false;
  }
  // eslint-disable-next-line no-alert
  if (!window.confirm(t('discovery.guardDiscard'))) return false;

  active.forEach(({ dirty, onDiscard }) => {
    if (dirty) onDiscard?.();
  });

  return true;
}

function startBlocking() {
  const session = getAccessToken();
  let unblock;
  let disposed = false;

  // Planner removes its cookie before assigning location.href on logout. Remove
  // history's own beforeunload listener in capture phase, before it can prompt.
  const checkSession = () => {
    if (getAccessToken() === session) return true;
    editors.clear();
    stopBlocking();
    return false;
  };
  const blockTransition = (transition) => {
    if (checkSession() && !canLeave()) return;
    unblock?.();
    unblock = null;
    transition.retry();
  };

  window.addEventListener('beforeunload', checkSession, true);
  unblock = history.block(blockTransition);
  // PUSH/REPLACE commit synchronously, but POP first reverses the traversal
  // and retry() schedules another one. Re-arm only after history commits it.
  const unlisten = history.listen(() => {
    if (!disposed && !unblock) unblock = history.block(blockTransition);
  });
  return () => {
    disposed = true;
    unblock?.();
    unblock = null;
    unlisten();
    window.removeEventListener('beforeunload', checkSession, true);
    stopBlocking = null;
  };
}

export default function useLeaveGuard({ busy = false, dirty = false, onDiscard }) {
  const [t] = useTranslation();
  const editor = useRef(null);
  const active = Boolean(busy || dirty);

  useLayoutEffect(() => {
    editor.current = { busy, dirty, onDiscard, t };
  }, [busy, dirty, onDiscard, t]);

  useLayoutEffect(() => {
    if (!active) return undefined;

    editors.add(editor);
    if (editors.size === 1) stopBlocking = startBlocking();
    return () => {
      editors.delete(editor);
      if (!editors.size) stopBlocking?.();
    };
  }, [active]);

  return editor;
}
