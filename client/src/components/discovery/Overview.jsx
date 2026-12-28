import React, { useState } from 'react';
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
import Brief from './Brief';
import styles from './DiscoveryPage.module.scss';

const transitions = {
  draft: ['active', 'archived'],
  active: ['completed', 'archived'],
  completed: ['active', 'archived'],
  archived: [],
};

function Overview() {
  const [t] = useTranslation();
  const { state, run, busy } = useDiscovery();
  const { item, members, links, progress } = state;
  const { isManager, isMember, status, canInvite } = item;
  const userId = useSelector(selectors.selectCurrentUserId);
  const users = useSelector(selectors.selectActiveUsers);
  const token = useSelector(selectors.selectAccessToken);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const ConfirmationPopup = usePopup(ConfirmationStep);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
  const InvitePopup = usePopup(AddStep);
  const [card, setCard] = useState('');
  const archived = status === 'archived';
  const disabled = busy || deleting;
  const refresh = () => dispatch({ type: ActionTypes.DISCOVERIES_REFRESH });

  const command = async (action, data) => {
    setFailed(false);
    try {
      await run(action, data);
    } catch {
      setFailed(true);
    } finally {
      refresh();
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await deleteDiscovery(item, { Authorization: `Bearer ${token}` });
      navigate(Paths.DISCOVERIES, { replace: true });
    } catch {
      setFailed(true);
      setDeleting(false);
    } finally {
      refresh();
    }
  };

  const save = async (data) => {
    await run('settings', data);
    refresh();
    setEditing(false);
  };

  const link = async (event) => {
    event.preventDefault();
    const cardId = card.trim().split(/[?#]/)[0].split('/').filter(Boolean).pop();
    if (cardId) {
      await command('linkCard', { cardId });
      setCard('');
    }
  };

  return (
    <>
      {failed && <p role="alert">{t('discovery.writeFailed')}</p>}
      <section className={styles.panel}>
        {progress && <strong>{t('discovery.progressSummary', progress)}</strong>}
        {editing && isManager && !archived ? (
          <Brief item={item} onSave={save} onCancel={() => setEditing(false)} />
        ) : (
          <>
            {['description', 'objective', 'scope'].map(
              (field) =>
                item[field] && (
                  <div key={field}>
                    <h3>{t(`discovery.brief_${field}`)}</h3>
                    <p className={styles.text}>{item[field]}</p>
                  </div>
                ),
            )}
            {isManager && (
              <div className={styles.row}>
                {!archived && (
                  <Button disabled={disabled} onClick={() => setEditing(true)}>
                    {t('discovery.editBrief')}
                  </Button>
                )}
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
                <ConfirmationPopup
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
            )}
          </>
        )}
      </section>
      <section className={styles.panel}>
        <h2>{t('discovery.participants')}</h2>
        <p>{t('discovery.audience')}</p>
        {members.map((member) => (
          <div className={styles.row} key={member.id}>
            {users.some((user) => user.id === member.id) && <UserAvatar id={member.id} />}
            <span>{member.name}</span>
            {(isManager || userId === member.id) && (
              <Button
                size="small"
                disabled={disabled}
                onClick={() => command('removeMember', { userId: member.id })}
              >
                {t(
                  userId === member.id ? 'discovery.leaveDiscovery' : 'discovery.removeParticipant',
                )}
              </Button>
            )}
          </div>
        ))}
        {isManager && !isMember && (
          <Button disabled={disabled} onClick={() => command('addMember', { userId })}>
            {t('discovery.joinDiscovery')}
          </Button>
        )}
        {isManager && canInvite && (
          <InvitePopup
            memberIds={members.map((member) => member.id)}
            onInvite={(id) => command('addMember', { userId: id })}
          >
            <Button
              icon="add user"
              content={t('discovery.inviteParticipant')}
              disabled={disabled}
            />
          </InvitePopup>
        )}
      </section>
      <section className={styles.panel}>
        <h2>{t('discovery.linkedCards')}</h2>
        {links.map(({ id, name, ticketCode }) => (
          <div key={id} className={styles.row}>
            <Link to={Paths.CARDS.replace(':id', id)}>
              {[ticketCode, name].filter(Boolean).join(' ')}
            </Link>
            {isMember && !archived && (
              <Button disabled={disabled} onClick={() => command('unlinkCard', { cardId: id })}>
                {t('discovery.unlinkCard')}
              </Button>
            )}
          </div>
        ))}
        {isMember && !archived && (
          <form onSubmit={link} className={styles.row}>
            <input
              className={styles.input}
              aria-label={t('discovery.cardAddress')}
              placeholder={t('discovery.cardAddress')}
              value={card}
              onChange={(event) => setCard(event.target.value)}
            />
            <Button type="submit" disabled={disabled || !card.trim()}>
              {t('discovery.linkCard')}
            </Button>
          </form>
        )}
      </section>
    </>
  );
}

export default Overview;
