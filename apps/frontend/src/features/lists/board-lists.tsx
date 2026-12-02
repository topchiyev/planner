import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AutoScroller } from '@dnd-kit/dom';
import { DragDropProvider, DragOverlay, PointerSensor, useDraggable, useDroppable, type DragEndEvent, type DragStartEvent } from '@dnd-kit/react';
import { useNavigate } from 'react-router';
import { boardHref } from '../workspace/workspace-navigation.js';
import { transferNotice } from '../transfers/transfer-navigation.js';
import type { TransferBoard } from '../transfers/transfer-board-picker.js';
import type { RelationshipCommandInput } from '@planner/contracts';
import { beforeList, KanbanDragContext, listDrag, listEnd, useKanbanDrag } from '../boards/kanban-drag.js';
import { QuickAddForm } from '../boards/quick-add-form.js';
import { WorkspaceIcon } from '../../app/workspace-icon.js';
import { EmptyState } from '../../app/page-state.js';
import { relationshipCommand } from '../projects/project-api.js';
import { useWorkspaceMutation } from '../projects/project-controls.js';
import type { loadNativeBoard } from '../workspace/workspace-loaders.js';
import { ListDetailsDialog, MoveListDialog, listColorNames } from './list-dialogs.js';
import './board-lists.css';

type Workspace = NonNullable<Awaited<ReturnType<typeof loadNativeBoard>>>;
export type BoardList = Workspace['lists'][number];
type MoveSnapshot = {
  boardId: string; list: BoardList; orderVersion: number; neighbors: BoardList[]; previousAnchor: string | null;
};

const pointerSensors = [PointerSensor];
const kanbanPlugins: NonNullable<React.ComponentProps<typeof DragDropProvider>['plugins']> =
  (defaults) => defaults.filter((plugin) => plugin !== AutoScroller);
const listErrors = new Map([
  ['LIST_ORDER_CONFLICT', 'The list order changed. Review the current order and try again.'],
  ['REVISION_CONFLICT', 'The board or list changed. Review the current information and try again.'],
  ['INVALID_LIST_ANCHOR', 'Choose a different list as the destination.'],
]);

function ListSummary({ list, showCount, count = list.cardCount }: { list: BoardList; showCount: boolean; count?: number }) {
  const kind = { active: 'Active', closed: 'Closed', archive: 'Archive', trash: 'Trash' }[list.kind];
  return <div className="board-list-summary">
    <strong>{list.name}</strong>
    <div className="board-list-info">
      {list.color && <span className="board-list-swatch" data-color={list.color} title={listColorNames[list.color]} aria-label={listColorNames[list.color]} role="img" />}
      <span>{kind}</span>{showCount && <span>{count} {count === 1 ? 'card' : 'cards'}</span>}
    </div>
  </div>;
}

export function ReadonlyBoardLists({ lists, counts, showCount, kanban, renderContents }: {
  lists: BoardList[]; counts?: ReadonlyMap<string, number>; showCount: boolean; kanban?: boolean;
  renderContents?: (list: BoardList) => ReactNode;
}) {
  return lists.length ? <div className={kanban ? 'board-lane' : undefined} role={kanban ? 'region' : undefined}
    aria-label={kanban ? 'Kanban board' : undefined} tabIndex={kanban ? 0 : undefined}>
    <ul aria-label="Board lists" className={'workspace-list-summary' + (kanban ? ' board-kanban-columns' : '')}>
      {lists.map((list) => <li key={list.id}>
        <ListSummary list={list} showCount={showCount} count={counts ? counts.get(list.id) ?? 0 : undefined} />
        {renderContents?.(list)}
      </li>)}
    </ul>
  </div> : <EmptyState title="No lists to show" />;
}

function EditableList({ list, count, showCount, busy, allowDrag, dragging, kanbanTarget, edit, move, focus, children }: {
  list: BoardList; count?: number; showCount: boolean; busy: boolean; allowDrag: boolean; dragging?: string;
  kanbanTarget?: string; edit: () => void; move: () => void; focus: (node: HTMLButtonElement | null) => void; children?: ReactNode;
}) {
  const drag = useDraggable({ id: list.id, type: listDrag, data: { name: list.name }, disabled: busy || !allowDrag });
  const drop = useDroppable({ id: beforeList(list.id), accept: listDrag, disabled: kanbanTarget !== undefined || !dragging || dragging === list.id });
  const register = useCallback((node: HTMLLIElement | null) => {
    if (allowDrag) drag.ref(node);
    drop.ref(node);
  }, [allowDrag, drag.ref, drop.ref]);
  return <li ref={register} data-kanban-list={list.id}
    data-list-drag-source={drag.isDragging || undefined}
    data-list-drop-target={(kanbanTarget !== undefined ? kanbanTarget === beforeList(list.id) : drop.isDropTarget) || undefined}>
    <div className="board-list-heading">
      <ListSummary list={list} count={count} showCount={showCount} />
      <div className="project-actions board-list-heading-actions">
        <button type="button" className="workspace-button" aria-label={'Edit ' + list.name} title="Edit list" disabled={busy || !!dragging}
          onClick={edit}><WorkspaceIcon name="edit" /><span>Edit</span></button>
        <button type="button" className="workspace-button" aria-label={'Move ' + list.name} title="Move list" disabled={busy || !!dragging}
          ref={focus} onClick={move}><WorkspaceIcon name="arrow" /><span>Move</span></button>
        {allowDrag && <span ref={drag.handleRef} className="board-list-handle" data-list-drag-handle tabIndex={-1}
          aria-hidden="true" title={'Drag ' + list.name}>⠿</span>}
      </div>
    </div>
    {children}
  </li>;
}

function AppendTarget({ active, kanbanTarget }: { active: boolean; kanbanTarget?: string }) {
  const end = useDroppable({ id: listEnd, accept: listDrag, disabled: kanbanTarget !== undefined || !active });
  return active ? <div className="board-list-append" aria-hidden="true" ref={end.ref} data-list-append
    data-list-drop-target={(kanbanTarget !== undefined ? kanbanTarget === listEnd : end.isDropTarget) || undefined}>Drop at the end</div> : null;
}

type Dialog = { kind: 'create' } | { kind: 'edit'; listId: string } | { kind: 'move'; snapshot: MoveSnapshot };

export function BoardLists({ workspace, lists, counts, kanban = false, renderContents, wrapDragContents }: {
  workspace: Workspace; lists: BoardList[]; counts?: ReadonlyMap<string, number>; kanban?: boolean; renderContents?: (list: BoardList) => ReactNode;
  wrapDragContents?: (content: ReactNode) => ReactNode;
}) {
  const navigate = useNavigate();
  const pointer = useKanbanDrag(kanban);
  const targetKey = kanban ? pointer.target ?? '' : undefined;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [quickTitle, setQuickTitle] = useState<string>();
  const [focusAdd, setFocusAdd] = useState(false);
  const [message, setMessage] = useState('');
  const [dragging, setDragging] = useState<string>();
  const gesture = useRef<MoveSnapshot | null>(null);
  const moveButtons = useRef(new Map<string, HTMLButtonElement>());
  const [restoreFocus, setRestoreFocus] = useState<string>();
  const createButton = useRef<HTMLButtonElement>(null);
  const action = useWorkspaceMutation(listErrors, 'The board or your access changed. Review the current information and try again.',
    'Enter a list name and choose a supported color.');

  useEffect(() => {
    if (restoreFocus && !action.busy) {
      (moveButtons.current.get(restoreFocus) ?? createButton.current)?.focus();
      setRestoreFocus(undefined);
    }
  }, [action.busy, restoreFocus]);
  useEffect(() => {
    if (focusAdd && !action.busy) { createButton.current?.focus(); setFocusAdd(false); }
  }, [action.busy, focusAdd]);

  const close = () => setDialog(null);

  function saveList(edit: BoardList | undefined, body: { name?: string; color?: BoardList['color']; kind?: 'active' | 'closed' }) {
    const command = edit ? 'lists.update' : 'lists.create';
    const { id, revision } = edit ?? workspace.board;
    void action.run([command, id, revision, body], (csrf, key) =>
      relationshipCommand(command, csrf, key, { id, revision, body }), () => {
        close();
        if (!edit && kanban) { setQuickTitle(undefined); setFocusAdd(true); }
        setMessage(edit ? 'List updated.' : 'List created.');
      });
  }

  const createControl = <div className="board-list-controls">
    {kanban && quickTitle !== undefined ? <QuickAddForm label="List name" submitLabel="Create list"
      value={quickTitle} onChange={setQuickTitle} busy={action.busy} problem={!dialog ? action.problem : ''}
      options={() => { action.clearProblem(); setDialog({ kind: 'create' }); }}
      cancel={() => { setQuickTitle(undefined); action.clearProblem(); setFocusAdd(true); }}
      submit={() => saveList(undefined, { name: quickTitle.trim(), kind: 'active', color: null })} />
      : <button className={'workspace-button ' + (kanban ? 'board-add-list' : 'workspace-button-primary')} type="button"
        ref={createButton} disabled={action.busy || !!dragging}
        onClick={() => { action.clearProblem(); setMessage(''); if (kanban) setQuickTitle(''); else setDialog({ kind: 'create' }); }}>
        {kanban && <WorkspaceIcon name="plus" />}Add list
      </button>}
  </div>;

  function snapshot(id: string): MoveSnapshot | null {
    const index = lists.findIndex((list) => list.id === id);
    if (index < 0) return null;
    return {
      boardId: workspace.board.id, list: lists[index], orderVersion: workspace.orderVersion,
      neighbors: lists.filter((list) => list.id !== id), previousAnchor: lists[index + 1]?.id ?? null,
    };
  }

  function runMove(state: MoveSnapshot, beforeListId: string | null, destination?: TransferBoard) {
    close();
    if (!destination && beforeListId === state.previousAnchor) {
      setRestoreFocus(state.list.id);
      return;
    }
    const { boardId, orderVersion, list } = state;
    const body: Omit<RelationshipCommandInput<'lists.move'>, 'id' | 'expectedRevision'> = {
      toBoardId: destination?.id ?? boardId, beforeListId, sourceOrderVersion: orderVersion,
      destinationOrderVersion: destination?.orderVersion ?? orderVersion,
    };
    setMessage('');
    void action.run(['lists.move', list.id, list.revision, body], (csrf, key) =>
      relationshipCommand('lists.move', csrf, key, { id: list.id, revision: list.revision, body }),
    async (result) => {
      if (result && result.data.list.boardId !== boardId) {
        await navigate(boardHref(result.data.list.boardId), { state: { transferNotice: transferNotice('List moved.', result.data.remaps) } });
      } else setMessage('Moved ' + list.name + '.');
    }).then(() => setRestoreFocus(list.id));
  }

  function dragStart(event: DragStartEvent) {
    pointer.start(event);
    const { operation } = event;
    if (operation.source?.type !== listDrag) return;
    gesture.current = typeof operation.source?.id === 'string' ? snapshot(operation.source.id) : null;
    setDragging(gesture.current?.list.id);
  }

  function dragEnd(event: DragEndEvent) {
    // Card placement also reads the final pointer before this gesture is cleared.
    queueMicrotask(pointer.stop);
    const { canceled, operation } = event;
    const state = gesture.current;
    gesture.current = null;
    setDragging(undefined);
    if (!state) return;
    const target = canceled ? null : kanban ? pointer.resolve(event)?.key : operation.target?.id;
    if (target === listEnd) runMove(state, null);
    else {
      const anchor = state.neighbors.find(({ id }) => target === beforeList(id));
      if (anchor) runMove(state, anchor.id);
      else setRestoreFocus(state.list.id);
    }
  }

  const edit = dialog?.kind === 'edit' ? lists.find(({ id }) => id === dialog.listId) : undefined;
  const details = dialog?.kind === 'create' || edit;
  const dragContents = <>
    <div ref={kanban ? pointer.lane : undefined} className={kanban ? 'board-lane' : undefined}
      role={kanban ? 'region' : undefined} aria-label={kanban ? 'Kanban board' : undefined} tabIndex={kanban ? 0 : undefined}>
      <ul className={'workspace-list-summary board-editable-lists' + (kanban ? ' board-kanban-columns' : '')} aria-label="Board lists">
        {lists.map((list) => <EditableList key={list.id} list={list} count={counts ? counts.get(list.id) ?? 0 : undefined}
          busy={action.busy} dragging={dragging} kanbanTarget={targetKey} showCount={workspace.preferences.showCardCount}
          allowDrag={lists.length > 1} edit={() => {
            action.clearProblem(); setMessage(''); setDialog({ kind: 'edit', listId: list.id });
          }} move={() => {
            const captured = snapshot(list.id);
            if (captured) { action.clearProblem(); setMessage(''); setDialog({ kind: 'move', snapshot: captured }); }
          }} focus={(node) => { if (node) moveButtons.current.set(list.id, node); else moveButtons.current.delete(list.id); }}>
          {renderContents?.(list)}
        </EditableList>)}
      </ul>
      {kanban && <div className="board-lane-end">{createControl}<AppendTarget active={!!dragging} kanbanTarget={targetKey} /></div>}
    </div>
    {!kanban && <AppendTarget active={!!dragging} />}
  </>;
  return <section className="board-lists" aria-label="Lists">
    {!kanban && createControl}
    {message && <p role="status">{message}</p>}
    {action.problem && !details && quickTitle === undefined && <p role="alert" className="workspace-problem">{action.problem}</p>}
    {lists.length > 0 || kanban ? <DragDropProvider sensors={pointerSensors} plugins={kanban ? kanbanPlugins : undefined}
      onDragStart={dragStart} onDragMove={pointer.move} onDragEnd={dragEnd}>
      <KanbanDragContext.Provider value={kanban ? pointer : null}>
        {wrapDragContents ? wrapDragContents(dragContents) : dragContents}
      </KanbanDragContext.Provider>
      {kanban && <DragOverlay className="kanban-drag-preview" dropAnimation={null}>{(source) =>
        <span aria-hidden="true">{typeof source.data.name === 'string' ? source.data.name : 'Moving'}</span>}</DragOverlay>}
    </DragDropProvider> : <EmptyState title="No lists to show" />}
    {details && <ListDetailsDialog list={edit} initialName={quickTitle} busy={action.busy} problem={action.problem}
      close={() => { action.clearProblem(); close(); }} save={(body) => saveList(edit, body)} />}
    {dialog?.kind === 'move' && <MoveListDialog {...dialog.snapshot} onClose={() => {
      close();
      setRestoreFocus(dialog.snapshot.list.id);
    }} onMove={(anchor, board) => runMove(dialog.snapshot, anchor, board)} />}
  </section>;
}
