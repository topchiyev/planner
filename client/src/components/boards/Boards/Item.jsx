/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import React, { useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router';
import { Draggable } from 'react-beautiful-dnd';
import { useTranslation } from 'react-i18next';
import { Button, Icon } from 'semantic-ui-react';
import { Tooltip } from '../../../lib/custom-ui';

import selectors from '../../../selectors';
import entryActions from '../../../entry-actions';
import Paths from '../../../constants/Paths';

import styles from './Item.module.scss';

const Item = React.memo(
  ({ id, type, tabKey, name, index, active, archived, unread, canEdit, canMove, moving }) => {
    const [t] = useTranslation();
    const dispatch = useDispatch();
    const board = type === 'board';
    const selectBoard = useMemo(() => selectors.makeSelectBoardById(), []);
    const selectTotal = useMemo(() => selectors.makeSelectNotificationsTotalByBoardId(), []);
    const editable = useSelector(
      (state) => board && canEdit && selectBoard(state, id)?.isPersisted,
    );
    const total = useSelector((state) => (board ? selectTotal(state, id) : unread));
    const label = board
      ? t('common.board')
      : t('discovery.tabDiscovery', { defaultValue: 'Discovery' });
    const title = `${label}: ${name}`;
    const description = [
      title,
      archived && t('discovery.status_archived'),
      total > 0 && t('discovery.unreadSummary', { count: total }),
    ]
      .filter(Boolean)
      .join(', ');
    const moveLabel = t('discovery.moveTab', { defaultValue: 'Move {{title}}', title });
    const text = useRef(null);
    const [expanded, setExpanded] = useState(false);

    return (
      <Draggable draggableId={tabKey} index={index} isDragDisabled={!canMove || moving}>
        {({ innerRef, draggableProps, dragHandleProps }) => (
          // eslint-disable-next-line react/jsx-props-no-spreading
          <div {...draggableProps} ref={innerRef} className={styles.wrapper} data-tab={tabKey}>
            <div className={classNames(styles.tab, active && styles.tabActive)}>
              {canMove && (
                <span
                  // eslint-disable-next-line react/jsx-props-no-spreading
                  {...dragHandleProps}
                  data-handle={tabKey}
                  className={styles.handle}
                  aria-label={moveLabel}
                  title={moveLabel}
                  aria-disabled={moving}
                >
                  <Icon fitted name="arrows alternate horizontal" />
                </span>
              )}
              <Link
                to={(board ? Paths.BOARDS : Paths.DISCOVERY).replace(':id', id)}
                aria-current={active ? 'page' : undefined}
                aria-label={description}
                title={description}
                className={styles.link}
                onClick={(event) => {
                  if (
                    active &&
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.shiftKey &&
                    !event.altKey
                  ) {
                    event.preventDefault();
                  }
                }}
                onFocus={() => setExpanded(text.current.scrollWidth > text.current.clientWidth)}
                onBlur={() => setExpanded(false)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setExpanded(false);
                }}
              >
                {!board && <Icon fitted name="compass outline" />}
                {archived && <Icon fitted name="archive" />}
                {total > 0 && <span className={styles.notifications}>{total}</span>}
                <span ref={text} className={styles.name}>
                  {name}
                </span>
                {expanded && (
                  <span aria-hidden="true" className={styles.fullName}>
                    {description}
                  </span>
                )}
              </Link>
              {editable && (
                <Tooltip content={t('action.edit', { context: 'title' })}>
                  <Button
                    className={styles.editButton}
                    aria-label={`${t('action.edit', { context: 'title' })}: ${name}`}
                    onClick={() => dispatch(entryActions.openBoardSettingsModal(id))}
                  >
                    <Icon fitted name="pencil" size="small" />
                  </Button>
                </Tooltip>
              )}
            </div>
          </div>
        )}
      </Draggable>
    );
  },
);

Item.propTypes = {
  id: PropTypes.string.isRequired,
  type: PropTypes.oneOf(['board', 'discovery']).isRequired,
  tabKey: PropTypes.string.isRequired,
  name: PropTypes.string.isRequired,
  index: PropTypes.number.isRequired,
  active: PropTypes.bool.isRequired,
  archived: PropTypes.bool.isRequired,
  unread: PropTypes.number,
  canEdit: PropTypes.bool.isRequired,
  canMove: PropTypes.bool.isRequired,
  moving: PropTypes.bool.isRequired,
};
Item.defaultProps = { unread: 0 };

export default Item;
