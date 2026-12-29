import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { createPortal } from 'react-dom';
import { useSelector, useStore } from 'react-redux';
import { useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Columns3, Compass, Plus } from 'lucide-react';

import actions from '../../../actions';
import boards from '../../../api/boards';
import { createDiscovery } from '../../../api/discoveries';
import { listProjectTabs } from '../../../api/project-tabs';
import ActionTypes from '../../../constants/ActionTypes';
import ModalTypes from '../../../constants/ModalTypes';
import Paths from '../../../constants/Paths';
import history from '../../../history';
import selectors from '../../../selectors';
import Brief from '../../discovery/Brief';
import WorkspaceDialog from '../../discovery/WorkspaceDialog';
import useLeaveGuard, { canStartCreation } from '../../discovery/useLeaveGuard';
import AddBoardStep from '../AddBoardStep';
import { useCreationDrafts } from './useProjectTabs';
import styles from './CreateMenu.module.scss';

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // randomUUID is restricted to secure contexts, unlike getRandomValues.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] % 16) + 64;
  bytes[8] = (bytes[8] % 64) + 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

// Keep only the opaque receipt and placement across reconnects/reloads. Never
// persist brief text. The server verifies the exact payload on replay.
function isExpired({ creationKey }) {
  const timestamp = Number(creationKey?.split?.('-')[0]);
  return !Number.isFinite(timestamp) || Date.now() - timestamp >= 86400000;
}
const fallback = new Map();
function readReceipt(scope) {
  try {
    return fallback.get(scope) || JSON.parse(sessionStorage.getItem(scope));
  } catch {
    return fallback.get(scope);
  }
}

function remember(scope, receipt) {
  fallback.delete(scope);
  try {
    if (receipt) sessionStorage.setItem(scope, JSON.stringify(receipt));
    else sessionStorage.removeItem(scope);
  } catch {
    if (receipt) fallback.set(scope, receipt);
  }
}

// A socket request may lose its callback entirely. Timeout means unknown,
// never failure: even if the request eventually commits, retry the same key.
async function withTimeout(request) {
  let timer;
  try {
    return await Promise.race([
      request,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timeout')), 30000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const missing = (error) => error?.status === 404 || error?.code === 'E_NOT_FOUND';
const forbidden = (error) =>
  missing(error) ||
  [401, 403].includes(error?.status) ||
  ['E_UNAUTHORIZED', 'E_FORBIDDEN'].includes(error?.code);

// A replay can also return 404 for a deleted result. Only managers receive
// a revision, including revision zero. A failed read is not proof of revocation.
async function lostManagement(projectId, token) {
  try {
    const tabs = await withTimeout(listProjectTabs(projectId, token));
    return !Number.isSafeInteger(tabs.revision);
  } catch (error) {
    return forbidden(error);
  }
}

function Menu({ projectId, userId, onCreated, drafts }) {
  const [t] = useTranslation();
  const navigate = useNavigate();
  const store = useStore();
  const trigger = useRef(null);
  const content = useRef(null);
  const sending = useRef(false);
  const [step, setStep] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState(null);
  const [denied, setDenied] = useState(false);
  const [previous, setPrevious] = useState(null);
  const guard = useLeaveGuard({
    busy: pending && !result,
    dirty: dirty && !result,
  });
  const board = step === 'board';
  const scope = `planner:create:${Paths.ROOT}:${userId}:${projectId}:`;
  const draftKey = (receipt) => (receipt ? scope + receipt.creationKey : null);
  const expired = previous && isExpired(previous);
  const choose = (kind) => {
    const receipt = readReceipt(scope + kind);
    setPrevious(receipt);
    setDirty(drafts.has(draftKey(receipt)));
    setStep(kind);
  };
  const labels = {
    menu: t('discovery.createItem', {
      defaultValue: 'Create board or discovery',
    }),
    board: t('action.createBoard'),
    discovery: t('discovery.createDiscovery', {
      defaultValue: 'Create discovery',
    }),
  };

  const current = useCallback(
    (state) =>
      trigger.current &&
      selectors.selectCurrentUserId(state) === userId &&
      selectors.selectPath(state).projectId === projectId &&
      selectors.selectIsCurrentUserManagerForCurrentProject(state) &&
      !selectors.selectIsSocketDisconnected(state),
    [projectId, userId],
  );

  useLayoutEffect(() => {
    const panel = content.current;
    if (!panel || pending) return;
    const target = panel.querySelector('input:enabled') || panel.querySelector('button');
    target?.focus();
  }, [step, previous, pending]);

  const close = (event) => {
    // Native dialog cancel can fire without a keydown (mobile Back or when
    // disabling the focused field). Only React may actually dismiss the form.
    event?.preventDefault();
    if (sending.current) return;
    // eslint-disable-next-line no-alert
    if (dirty && !window.confirm(t('discovery.guardDiscard'))) return;
    drafts.delete(draftKey(previous));
    setStep(null);
    setDirty(false);
    setPrevious(null);
    requestAnimationFrame(() => trigger.current?.focus());
  };

  const startOver = () => {
    const message = t('discovery.confirmNewCreation', {
      defaultValue: 'Have you checked the project? Starting over may create a duplicate.',
    });
    // eslint-disable-next-line no-alert
    if (!window.confirm(message)) return;
    remember(scope + step, null);
    drafts.delete(draftKey(previous));
    setPrevious(null);
  };

  const submit = async (data) => {
    const state = store.getState();
    if (sending.current || !current(state) || !canStartCreation(guard)) return;
    const receipt = previous || {
      creationKey: `${Date.now()}-${uuid()}`,
    };
    if (isExpired(receipt)) {
      setPrevious({ ...receipt });
      return;
    }
    sending.current = true;
    setPending(true);
    remember(scope + step, receipt);
    const token = selectors.selectAccessToken(state);
    const headers = { Authorization: `Bearer ${token}` };
    const { creationKey } = receipt;
    drafts.set(draftKey(receipt), data);
    try {
      const response = await withTimeout(
        board
          ? boards.createBoard(projectId, { ...data, creationKey, requestId: uuid() }, headers)
          : createDiscovery({ ...data, creationKey, projectId }, headers),
      );
      if (board ? !response.item?.id || !response.included?.boardMemberships : !response.id) {
        throw new Error('Unconfirmed creation');
      }
      if (current(store.getState())) {
        setResult({ response, key: draftKey(receipt) });
      }
    } catch (error) {
      if (!current(store.getState())) return;
      const deniedAccess =
        previous && missing(error) ? await lostManagement(projectId, token) : forbidden(error);
      if (!current(store.getState())) return;
      if (deniedAccess) {
        drafts.clear();
        setDenied(true);
        setDirty(false);
      } else {
        setPrevious(receipt);
      }
      if (forbidden(error)) onCreated();
      sending.current = false;
      setPending(false);
    }
  };

  // Wait for this form's busy guard to disarm. The normal history blocker still
  // protects any other editors; never insert an optimistic board or membership.
  useEffect(() => {
    if (!result || !sending.current || !current(store.getState())) return;
    sending.current = false;
    drafts.delete(result.key);
    remember(scope + step, null);
    setStep(null);
    setDirty(false);
    setPending(false);
    setResult(null);
    if (board) {
      const { item, included } = result.response;
      store.dispatch(actions.handleBoardCreate(item, included.boardMemberships));
      const path = Paths.BOARDS.replace(':id', item.id);
      navigate(path);
      if (history.location.pathname === path) {
        store.dispatch(
          actions.openModal(ModalTypes.BOARD_SETTINGS, { id: item.id, openPreferences: true }),
        );
      }
    } else {
      store.dispatch({ type: ActionTypes.DISCOVERIES_REFRESH });
      navigate(Paths.DISCOVERY.replace(':id', result.response.id));
    }
    onCreated();
  }, [result, current, store, scope, step, board, onCreated, navigate, drafts]);

  if (denied) return null;
  const Form = board ? AddBoardStep : Brief;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={styles.trigger}
        aria-label={labels.menu}
        title={labels.menu}
        aria-expanded={!!step}
        aria-haspopup="dialog"
        onClick={() => canStartCreation() && setStep('menu')}
      >
        <Plus size={19} aria-hidden />
      </button>
      {step &&
        createPortal(
          <WorkspaceDialog title={labels[step]} onClose={close}>
            <div
              className={styles.content}
              ref={content}
              onChangeCapture={() => setDirty(true)}
              aria-busy={pending}
            >
              {step === 'menu' ? (
                <div
                  role="menu"
                  tabIndex={-1}
                  aria-label={labels.menu}
                  onKeyDown={(event) => {
                    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
                      event.preventDefault();
                      const { firstElementChild, lastElementChild } = event.currentTarget;
                      (event.target === firstElementChild
                        ? lastElementChild
                        : firstElementChild
                      ).focus();
                    }
                  }}
                >
                  <button role="menuitem" type="button" onClick={() => choose('board')}>
                    <Columns3 size={18} aria-hidden />
                    {labels.board}
                  </button>
                  <button role="menuitem" type="button" onClick={() => choose('discovery')}>
                    <Compass size={18} aria-hidden />
                    {labels.discovery}
                  </button>
                </div>
              ) : (
                <>
                  {previous && !pending && (
                    <div role="alert">
                      {expired
                        ? t('discovery.createExpired', {
                            defaultValue:
                              'The 24-hour retry window has ended. Check the project before creating another item.',
                          })
                        : t('discovery.createUnconfirmed', {
                            defaultValue:
                              'Creation not confirmed. Retry with the same details, or check the project before starting over.',
                          })}
                      <button type="button" className={styles.reset} onClick={startOver}>
                        {t('discovery.startOver', {
                          defaultValue: 'Start over',
                        })}
                      </button>
                    </div>
                  )}
                  <Form
                    initialValues={drafts.get(draftKey(previous))}
                    onCancel={close}
                    onSave={submit}
                    pending={pending || !!expired}
                    submitLabel={
                      previous
                        ? t('discovery.retryCreation', {
                            defaultValue: 'Retry',
                          })
                        : labels[step]
                    }
                  />
                </>
              )}
            </div>
          </WorkspaceDialog>,
          document.body,
        )}
    </>
  );
}

function CreateMenu({ projectId, onCreated }) {
  const { key } = useLocation();
  const userId = useSelector(selectors.selectCurrentUserId);
  const manager = useSelector(selectors.selectIsCurrentUserManagerForCurrentProject);
  const disconnected = useSelector(selectors.selectIsSocketDisconnected);
  const drafts = useCreationDrafts();
  return manager && userId && !disconnected ? (
    <Menu
      key={`${userId}:${projectId}:${key}`}
      drafts={drafts}
      projectId={projectId}
      userId={userId}
      onCreated={onCreated}
    />
  ) : null;
}

CreateMenu.propTypes = {
  projectId: PropTypes.string.isRequired,
  onCreated: PropTypes.func.isRequired,
};
Menu.propTypes = {
  ...CreateMenu.propTypes,
  drafts: PropTypes.instanceOf(Map).isRequired,
  userId: PropTypes.string.isRequired,
};
export default CreateMenu;
