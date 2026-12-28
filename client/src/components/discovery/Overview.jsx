import React, { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from 'semantic-ui-react';

import { usePopup } from '../../lib/popup';
import AddStep from '../board-memberships/BoardMemberships/AddStep';
import UserAvatar from '../users/UserAvatar';
import ConfirmationStep from '../common/ConfirmationStep';
import selectors from '../../selectors';
import ActionTypes from '../../constants/ActionTypes';
import Paths from '../../constants/Paths';
import { deleteDiscovery } from '../../api/discoveries';
import { useDiscovery } from './useDiscovery';
import useLeaveGuard from './useLeaveGuard';
import Brief from './Brief';
import styles from './Overview.module.scss';

const transitions = {
  draft: ['active', 'archived'],
  active: ['completed', 'archived'],
  completed: ['active', 'archived'],
  archived: [],
};

function Summary() {
  const [t] = useTranslation();
  const {
    state: { item, progress },
  } = useDiscovery();
  const fields = ['description', 'objective', 'scope'].filter((field) => item[field]);
  return (
    <>
      {progress && <strong>{t('discovery.progressSummary', progress)}</strong>}
      {!fields.length && <p>{t('discovery.emptyBrief')}</p>}
      {fields.map((field) => (
        <div key={field}>
          <h3>{t(`discovery.brief_${field}`)}</h3>
          <p className={styles.text}>{item[field]}</p>
        </div>
      ))}
    </>
  );
}

function People({ command }) {
  const [t] = useTranslation();
  const {
    state: { item, members, readGeneration },
    busy,
  } = useDiscovery();
  const userId = useSelector(selectors.selectCurrentUserId);
  const users = useSelector(selectors.selectActiveUsers);
  const InvitePopup = usePopup(AddStep);

  return (
    <>
      <p>{t('discovery.audience')}</p>
      {item.isManager && (!item.isMember || item.canInvite) && (
        <div className={styles.row}>
          {!item.isMember && (
            <Button disabled={busy} onClick={() => command('addMember', { userId })}>
              {t('discovery.joinDiscovery')}
            </Button>
          )}
          {item.canInvite && (
            <InvitePopup
              key={readGeneration}
              memberIds={members.map((member) => member.id)}
              onInvite={(id) => command('addMember', { userId: id })}
            >
              <Button primary disabled={busy}>
                {t('discovery.inviteParticipant')}
              </Button>
            </InvitePopup>
          )}
        </div>
      )}
      {!members.length && <p>{t('discovery.emptyParticipants')}</p>}
      <ul className={styles.list}>
        {members.map((member) => (
          <li className={styles.row} key={member.id}>
            {users.some((user) => user.id === member.id) && <UserAvatar id={member.id} />}
            <span className={styles.name}>{member.name}</span>
            {(item.isManager || userId === member.id) && (
              <Button
                disabled={busy}
                onClick={() => command('removeMember', { userId: member.id })}
              >
                {t(
                  userId === member.id ? 'discovery.leaveDiscovery' : 'discovery.removeParticipant',
                )}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function LinkForm({ command }) {
  const [t] = useTranslation();
  const { busy } = useDiscovery();
  const [card, setCard] = useState('');
  useLeaveGuard({ dirty: !!card.trim() });
  const cardId = card.trim().split(/[?#]/)[0].split('/').filter(Boolean).pop();

  const link = async (event) => {
    event.preventDefault();
    if (cardId && (await command('linkCard', { cardId }))) setCard('');
  };

  return (
    <form onSubmit={link} className={styles.form}>
      <label className={styles.field} htmlFor="cardAddress">
        {t('discovery.cardAddress')}
        <input
          id="cardAddress"
          disabled={busy}
          value={card}
          onChange={(event) => setCard(event.target.value)}
        />
      </label>
      <Button primary type="submit" disabled={busy || !cardId}>
        {t('discovery.linkCard')}
      </Button>
    </form>
  );
}

function Links({ command }) {
  const [t] = useTranslation();
  const {
    state: { item, links },
    busy,
  } = useDiscovery();
  const editable = item.isMember && ['draft', 'active'].includes(item.status);
  return (
    <>
      {editable && <LinkForm command={command} />}
      {!links.length && <p>{t('discovery.emptyLinkedCards')}</p>}
      <ul className={styles.list}>
        {links.map(({ id, name, ticketCode }) => (
          <li key={id} className={styles.row}>
            <Link className={styles.name} to={Paths.CARDS.replace(':id', id)}>
              {[ticketCode, name].filter(Boolean).join(' ')}
            </Link>
            {editable && (
              <Button disabled={busy} onClick={() => command('unlinkCard', { cardId: id })}>
                {t('discovery.unlinkCard')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function Settings({ command }) {
  const [t] = useTranslation();
  const {
    state: { item, readGeneration },
    busy,
    run,
  } = useDiscovery();
  const { status } = item;
  const token = useSelector(selectors.selectAccessToken);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const ConfirmationPopup = usePopup(ConfirmationStep);
  const [deletion, setDeletion] = useState('');
  const disabled = busy || deletion === 'pending';
  useLeaveGuard({ busy: deletion === 'pending' });
  useEffect(() => {
    if (deletion === 'done') navigate(Paths.DISCOVERIES, { replace: true });
  }, [deletion, navigate]);

  const remove = async () => {
    setDeletion('pending');
    try {
      await deleteDiscovery(item, { Authorization: `Bearer ${token}` });
      setDeletion('done');
    } catch {
      setDeletion('failed');
    } finally {
      dispatch({ type: ActionTypes.DISCOVERIES_REFRESH });
    }
  };

  const save = async (data) => {
    await run('settings', data);
    dispatch({ type: ActionTypes.DISCOVERIES_REFRESH });
    setEditing(false);
  };

  // A concurrent archive makes the original revision stale. Keep edits available to copy.
  if (editing) {
    return <Brief item={item} onSave={save} onCancel={() => setEditing(false)} />;
  }
  return (
    <>
      <div>
        <h3>{item.title}</h3>
        {status !== 'archived' && (
          <Button disabled={disabled} onClick={() => setEditing(true)}>
            {t('discovery.editBrief')}
          </Button>
        )}
      </div>
      <div>
        <h3>{t('discovery.discoveryLifecycle')}</h3>
        <div className={styles.row}>
          <strong>{t(`discovery.status_${status}`)}</strong>
          {transitions[status].map((next) => (
            <Button
              key={next}
              disabled={disabled}
              onClick={() => command('settings', { status: next })}
            >
              {t(
                status === 'completed' && next === 'active'
                  ? 'discovery.reopenDiscovery'
                  : `discovery.change_${next}`,
              )}
            </Button>
          ))}
        </div>
      </div>
      <div className={styles.danger}>
        <h3>{t('discovery.permanentDeletion')}</h3>
        {deletion === 'failed' && <p role="alert">{t('discovery.writeFailed')}</p>}
        <ConfirmationPopup
          key={readGeneration}
          title="discovery.deleteDiscovery"
          content="discovery.confirmDelete"
          buttonContent="discovery.deleteDiscovery"
          typeValue={item.title.length <= 128 ? item.title : item.id}
          typeContent="discovery.confirmValue"
          onConfirm={remove}
        >
          <Button negative disabled={disabled}>
            {t('discovery.deleteDiscovery')}
          </Button>
        </ConfirmationPopup>
      </div>
    </>
  );
}

const commandProps = { command: PropTypes.func.isRequired };
People.propTypes = commandProps;
Links.propTypes = commandProps;
LinkForm.propTypes = commandProps;
Settings.propTypes = commandProps;

const panels = {
  brief: ['workspaceBrief', Summary],
  people: ['workspacePeople', People],
  links: ['linkedCards', Links],
  settings: ['workspaceSettings', Settings],
};

function Overview({ workspace }) {
  const [t] = useTranslation();
  const {
    state: { item },
    busy,
    run,
  } = useDiscovery();
  const dispatch = useDispatch();
  const [failed, setFailed] = useState(false);
  const heading = useRef(null);
  const { panel } = workspace;
  const [label, Panel] =
    Object.hasOwn(panels, panel) && (panel !== 'settings' || item.isManager)
      ? panels[panel]
      : panels.brief;

  useLeaveGuard({ busy });
  useEffect(() => {
    setFailed(false);
    heading.current.focus();
  }, [Panel, item.id]);

  const command = async (action, data) => {
    setFailed(false);
    try {
      await run(action, data);
      return true;
    } catch {
      setFailed(true);
      return false;
    } finally {
      dispatch({ type: ActionTypes.DISCOVERIES_REFRESH });
    }
  };

  return (
    <section className={styles.panel}>
      <h2 tabIndex={-1} ref={heading}>
        {t(`discovery.${label}`)}
      </h2>
      {failed && <p role="alert">{t('discovery.writeFailed')}</p>}
      <Panel key={item.id} command={command} />
    </section>
  );
}

Overview.propTypes = {
  workspace: PropTypes.shape({ panel: PropTypes.string.isRequired }).isRequired,
};

export default Overview;
