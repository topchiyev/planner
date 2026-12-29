/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { DragDropContext, Droppable } from 'react-beautiful-dnd';
import { useTranslation } from 'react-i18next';
import { closePopup } from '../../../lib/popup';

import selectors from '../../../selectors';
import DroppableTypes from '../../../constants/DroppableTypes';
import Item from './Item';
import CreateMenu from './CreateMenu';
import useProjectTabs from './useProjectTabs';

import styles from './Boards.module.scss';
import globalStyles from '../../../styles.module.scss';

const identity = (item) => (item ? { type: item.type, id: item.id } : null);
const tabKey = ({ type, id }) => `${type}:${id}`;

const Boards = React.memo(() => {
  const [t] = useTranslation();
  const { projectId, boardId, discoveryId } = useSelector(selectors.selectPath);
  const manager = useSelector(selectors.selectIsCurrentUserManagerForCurrentProject);
  const editing = useSelector(selectors.selectIsEditModeEnabled);
  const discoveries = useSelector(selectors.selectProjectDiscoveries);
  const summaries = useMemo(() => new Map(discoveries.map((d) => [d.id, d])), [discoveries]);
  const { items, revision, loading, error, refresh, move } = useProjectTabs(projectId);
  const [moving, setMoving] = useState(false);
  const scroller = useRef(null);
  const drag = useRef(null);
  const restore = useRef(null);
  const canEdit = manager && editing;
  const canMove = canEdit && items?.length > 1 && Number.isSafeInteger(revision);

  useLayoutEffect(
    () => () => {
      if (drag.current) document.body.classList.remove(globalStyles.dragging);
    },
    [],
  );

  useLayoutEffect(() => {
    const viewport = scroller.current;
    const updateEdges = () => {
      viewport.style.setProperty('--strip-width', `${viewport.clientWidth}px`);
      const remaining = viewport.scrollWidth - viewport.clientWidth;
      const offset = Math.abs(viewport.scrollLeft);
      viewport.toggleAttribute('data-before', offset > 1);
      viewport.toggleAttribute('data-after', remaining - offset > 1);
    };
    const reveal = () => {
      const handle = restore.current;
      if (handle && !moving) {
        restore.current = null;
        if (document.activeElement === document.body || document.activeElement === handle) {
          handle.focus({ preventScroll: true });
        }
      }
      const tab = viewport.contains(document.activeElement)
        ? document.activeElement.closest('[data-tab]')
        : viewport.querySelector('[aria-current="page"]')?.closest('[data-tab]');
      tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      updateEdges();
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(viewport);
    observer.observe(viewport.firstElementChild);
    viewport.addEventListener('scroll', updateEdges, { passive: true });
    return () => {
      viewport.removeEventListener('scroll', updateEdges);
      observer.disconnect();
    };
  }, [items, moving, boardId, discoveryId]);

  const handleDragStart = () => {
    drag.current = { projectId, revision };
    document.body.classList.add(globalStyles.dragging);
    closePopup();
  };

  const handleDragEnd = async ({ draggableId, source, destination }) => {
    document.body.classList.remove(globalStyles.dragging);
    const start = drag.current;
    drag.current = null;
    if (!destination || source.index === destination.index || !canMove || moving) return;

    // A socket refresh during a drag can change the meaning of either index.
    const item = items[source.index];
    if (
      start?.projectId !== projectId ||
      start.revision !== revision ||
      !item ||
      tabKey(item) !== draggableId
    ) {
      refresh();
      return;
    }

    const before = items[destination.index + (source.index < destination.index ? 1 : 0)];
    const handle = scroller.current.querySelectorAll('[data-handle]')[source.index];
    restore.current = handle;
    setMoving(true);
    try {
      if (!(await move(identity(item), identity(before)))) refresh();
    } finally {
      setMoving(false);
    }
  };

  const handleWheel = ({ deltaX, deltaY, ctrlKey }) => {
    if (!ctrlKey && !deltaX) scroller.current.scrollBy({ left: deltaY });
  };

  return (
    <nav
      aria-label={t('discovery.projectTabs', { defaultValue: 'Project tabs' })}
      className={styles.wrapper}
    >
      <div
        ref={scroller}
        className={styles.tabsWrapper}
        onWheel={handleWheel}
        aria-busy={loading || moving}
      >
        <DragDropContext
          dragHandleUsageInstructions={t('discovery.tabMoveHelp', {
            defaultValue:
              'Press Space to pick up, left or right to move, Space to drop or Escape to cancel.',
          })}
          onBeforeDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <Droppable droppableId="boards" type={DroppableTypes.BOARD} direction="horizontal">
            {({ innerRef, droppableProps, placeholder }) => (
              // eslint-disable-next-line react/jsx-props-no-spreading
              <div {...droppableProps} ref={innerRef} className={styles.tabs}>
                {items?.map(({ id, type, name }, index) => {
                  const key = tabKey({ type, id });
                  const summary = type === 'discovery' ? summaries.get(id) : null;
                  return (
                    <Item
                      key={key}
                      tabKey={key}
                      id={id}
                      type={type}
                      name={name}
                      index={index}
                      active={id === (type === 'board' ? boardId : discoveryId)}
                      unread={summary?.unreadCount}
                      archived={summary?.status === 'archived'}
                      canEdit={!!canEdit}
                      canMove={!!canMove}
                      moving={moving}
                    />
                  );
                })}
                {placeholder}
              </div>
            )}
          </Droppable>
        </DragDropContext>
      </div>
      {error && (boardId || discoveryId) && (
        <button type="button" className={styles.retry} onClick={refresh}>
          {t('discovery.retryTabs', { defaultValue: 'Retry tabs' })}
        </button>
      )}
      {manager && <CreateMenu key={projectId} projectId={projectId} onCreated={refresh} />}
    </nav>
  );
});

export default Boards;
