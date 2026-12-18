import React, { useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Button, Form, Radio, Segment } from 'semantic-ui-react';

import selectors from '../../../../selectors';
import entryActions from '../../../../entry-actions';

import styles from './Others.module.scss';

const Ticketing = React.memo(() => {
  const selectBoard = useMemo(() => selectors.makeSelectBoardById(), []);
  const board = useSelector((state) =>
    selectBoard(state, selectors.selectCurrentModal(state).params.id),
  );
  const dispatch = useDispatch();
  const [t] = useTranslation();
  const [draft, setDraft] = useState(null);
  const enabled = draft?.enabled ?? !!board.ticketingEnabled;
  const prefix = draft?.prefix ?? board.ticketPrefix ?? '';
  const valid = /^[a-zA-Z][a-zA-Z0-9]{0,15}$/.test(prefix.trim());
  const normalized = prefix.trim().toUpperCase();
  const changed =
    enabled !== !!board.ticketingEnabled || (enabled && normalized !== board.ticketPrefix);
  const canSave = changed && (!enabled || valid);
  const save = () => {
    if (!canSave) return;
    dispatch(
      entryActions.updateBoard(board.id, {
        ticketingEnabled: enabled,
        ...(enabled && { ticketPrefix: normalized }),
      }),
    );
    setDraft(null);
  };

  return (
    <Segment basic>
      <Form onSubmit={save}>
        <Radio
          toggle
          name="ticketingEnabled"
          checked={enabled}
          label={t('ticketing.enable')}
          className={styles.radio}
          onChange={() => setDraft({ enabled: !enabled, prefix })}
        />
        {enabled && (
          <>
            <Form.Input
              id="ticket-prefix"
              label={t('ticketing.prefix')}
              name="ticketPrefix"
              value={prefix}
              autoComplete="off"
              placeholder="WS"
              onChange={(_, { value }) => setDraft({ enabled, prefix: value })}
            />
            <p aria-live="polite">
              {valid
                ? t('ticketing.preview', { code: `${normalized}-BG-001` })
                : t('ticketing.format')}
            </p>
          </>
        )}
        <p>{t('ticketing.rules')}</p>
        <Button positive type="submit" disabled={!canSave}>
          {t('action.save')}
        </Button>
      </Form>
    </Segment>
  );
});

export default Ticketing;
