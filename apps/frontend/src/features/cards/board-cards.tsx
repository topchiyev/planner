import { replaceBrowserLocation } from '../../app/browser-paths.js';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useRevalidator } from 'react-router';
import { workspaceSignInPath, type RelationshipCommandInput, type WorkspaceReadOutput } from '@planner/contracts';
import { WorkspaceIcon } from '../../app/workspace-icon.js';
import { QuickAddForm } from '../boards/quick-add-form.js';
import { BoardCardPlacement, CardAppendTarget, DraggableBoardCard, MoveCardButton } from './card-placement-dnd.js';
import { ClearTrash, ListMaintenanceButtons } from '../lists/list-maintenance.js';
import { CardFrontCover } from '../media/card-cover.js';
import { FrontFields } from '../fields/workspace-fields.js';
import { FrontChecklists } from '../checklists/checklist-display.js';
import { DeleteList } from '../lists/delete-list.js';
import { BoardLists, ReadonlyBoardLists, type BoardList } from '../lists/board-lists.js';
import { relationshipCommand } from '../projects/project-api.js';
import { WorkspaceDialog, useWorkspaceMutation } from '../projects/project-controls.js';
import { boardFilterLocation, hasBoardFilters } from '../workspace/board-filter-route.js';
import { useBoardRefresh } from '../boards/board-refresh.js';
import { WorkspaceRequestError } from '../workspace/workspace-api.js';
import type { loadNativeBoard } from '../workspace/workspace-loaders.js';
import { anchorPage, type PlacementCard } from './card-placement.js';
import './board-cards.css';

type Workspace = NonNullable<Awaited<ReturnType<typeof loadNativeBoard>>>;
type CardPage = WorkspaceReadOutput<'boardCards'>;
type Card = CardPage['data'][number];
export type BoardCardContext = 'board' | 'archive' | 'trash';
export type BoardView = 'kanban' | 'grid' | 'list';

export const cardOpenerId = (id: string) => 'board-card-' + id;

let cardOpener: { scope: string; path: string; search: string; key: string; id: string } | undefined;

export function getCardOpener(scope: string, path: string, search: string, key: string, returnKey: unknown) {
  if (cardOpener?.scope === scope && cardOpener.path === path && cardOpener.search === search &&
    (cardOpener.key === key || cardOpener.key === returnKey)) return cardOpener.id;
}
const errors = new Map([
  ['CARD_ORDER_CONFLICT', 'The card order changed. Review the current list and try again.'],
  ['CARD_TYPE_RESTRICTED', 'This board does not allow the selected card type.'],
]);

function cardPath(boardId: string, cardId: string) {
  return `/boards/${boardId}/cards/${cardId}`;
}

export function BoardCards({ workspace, lists, context, view, removed }: {
  workspace: Workspace; lists: BoardList[]; context: BoardCardContext; view: BoardView; removed?: ReadonlySet<string>;
}) {
  const { pathname, search } = useLocation();
  const current = workspace.cardsPage;
  const revalidator = useRevalidator();
  const editable = context === 'board' && workspace.board.permissions.canEdit;
  if (!current) return <p className="workspace-problem" role="alert">
    Cards couldn’t load. <button className="workspace-button" type="button" disabled={revalidator.state !== 'idle'}
      onClick={() => void revalidator.revalidate()}>Retry</button>
  </p>;
  const cards = removed?.size ? current.data.filter((card) => !removed.has(card.id)) : current.data;
  const kanban = view === 'kanban';
  const counts = new Map(current.counts.map(({ listId, count }) => [listId, count]));
  const listsById = new Map(lists.map((list) => [list.id, list]));
  const validation = current.searchValidation;
  const pageTo = (cursor: string | null) => ({ pathname, search: boardFilterLocation(search, workspace.recipe, cursor) });
  const trash = context === 'trash' ? lists.find(({ kind }) => kind === 'trash') : undefined;
  const display = kanban ? null : <FlatCards view={view} cards={cards} lists={listsById}
    search={search} workspace={workspace} editable={editable} />;
  const contents = (list: BoardList) => <>
    {kanban && <ColumnCards cards={cards.filter((card) => card.listId === list.id)}
      list={list} search={search} workspace={workspace} editable={editable} />}
    {editable && <ListCardActions workspace={workspace} list={list} quick={kanban} />}
  </>;

  return <>
    {validation === 'invalid-pattern' ? <p className="board-card-state" role="status">Enter a valid slash-delimited search pattern.</p>
      : validation === 'search-limit' ? <p className="board-card-state" role="status">Search reached its scan limit. Narrow the filters and try again.</p>
        : !cards.length && <p className="board-card-state" role="status">{hasBoardFilters(workspace.recipe) ? 'No matching cards' : 'No cards to show'}</p>}
    {trash && <ClearTrash workspace={workspace} trash={trash} />}
    {editable ? <BoardLists key={workspace.board.id} workspace={workspace} lists={lists} counts={counts} kanban={kanban} renderContents={contents}
      wrapDragContents={(children) => <BoardCardPlacement workspace={workspace} cards={cards}>{children}{display}</BoardCardPlacement>} />
      : <>
        <ReadonlyBoardLists lists={lists} counts={counts}
          showCount={workspace.preferences.showCardCount} kanban={kanban} renderContents={kanban ? contents : undefined} />
        {display}
      </>}
    {(workspace.recipeCursor || current.page.nextCursor) && <nav aria-label="Card pages" className="workspace-pagination">
      {workspace.recipeCursor && <Link to={pageTo(null)}>First page</Link>}
      {current.page.nextCursor && <Link to={pageTo(current.page.nextCursor)}>Next page</Link>}
    </nav>}
  </>;
}

type Face = { card: Card; workspace: Workspace; search: string; list?: BoardList; showStatus?: boolean };
const ageFormat = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

function CardAge({ date }: { date: string }) {
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 86_400_000));
  return <time dateTime={date}>Created {ageFormat.format(days ? -days : 0, 'day')}</time>;
}

function CardFace({ card, workspace, search, list, showStatus = true }: Face) {
  const { key, pathname } = useLocation();
  const boardPath = '/boards/' + card.boardId;
  const { showCreator, showCardAge } = workspace.preferences;
  return <div className="board-card-face">
    <CardFrontCover cover={card.cover} />
    <Link id={cardOpenerId(card.id)} data-clipboard-card={card.id} to={{ pathname: cardPath(card.boardId, card.id), search }}
      state={pathname === boardPath ? { cardReturnKey: key } : undefined}
      onClick={(event) => {
        if (pathname === boardPath && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey)
          cardOpener = { scope: workspace.recipeScope, path: boardPath, search, key, id: card.id };
      }}>{card.name}</Link>
    {(list || (showStatus && card.closed) || (showCreator && card.creator) || showCardAge) &&
      <div className="board-card-meta">
        {list && <span>{list.name}</span>}{showStatus && card.closed && <span>Closed</span>}
        {showCreator && card.creator && <span>Created by {card.creator.name}</span>}
        {showCardAge && <CardAge date={card.createdAt} />}
      </div>}
    <FrontChecklists groups={card.frontChecklists} /><FrontFields fields={card.frontFields} />
  </div>;
}

function ColumnCards({ cards, list, workspace, search, editable }: {
  cards: Card[]; list: BoardList; workspace: Workspace; search: string; editable: boolean;
}) {
  return <div className="board-column-scroll">
    {cards.length > 0 && <ul className="board-cards" aria-label={'Cards in ' + list.name}>
      {cards.map((card) => {
        const face = <CardFace card={card} workspace={workspace} search={search} />;
        return editable ? <DraggableBoardCard card={card} key={card.id}>{face}</DraggableBoardCard> : <li key={card.id}>{face}</li>;
      })}
    </ul>}
  </div>;
}

function FlatCards({ view, cards, lists, workspace, search, editable }: {
  view: Exclude<BoardView, 'kanban'>; cards: Card[]; lists: ReadonlyMap<string, BoardList>;
  workspace: Workspace; search: string; editable: boolean;
}) {
  if (!cards.length) return null;
  if (view === 'grid') return <ul className="board-card-grid" aria-label="Card grid">
    {cards.map((card) => <li key={card.id}>
      <CardFace card={card} workspace={workspace} search={search} list={lists.get(card.listId)} />
      {editable && <MoveCardButton card={card} />}
    </li>)}
  </ul>;
  return <div className="board-card-table-scroll" tabIndex={0} role="region" aria-label="Card list">
    <table className="board-card-table" aria-label="Cards">
      <thead><tr><th scope="col">Card</th><th scope="col">List</th><th scope="col">Status</th>
        {editable && <th scope="col">Actions</th>}</tr></thead>
      <tbody>{cards.map((card) => <tr key={card.id}>
        <td><CardFace card={card} workspace={workspace} search={search} showStatus={false} /></td>
        <td>{lists.get(card.listId)?.name}</td>
        <td>{card.closed ? 'Closed' : 'Open'}</td>
        {editable && <td><MoveCardButton card={card} /></td>}
      </tr>)}</tbody>
    </table>
  </div>;
}

type NewCardBody = Omit<RelationshipCommandInput<'cards.create'>, 'id' | 'expectedRevision'>;

function useCreateCard(list: BoardList) {
  const action = useWorkspaceMutation(errors, 'This list or your access changed. Review the current information and try again.',
    'Check the card name and type.');
  return { ...action, create(body: NewCardBody, done: (card: PlacementCard) => void | Promise<void>, refresh = true) {
    return action.run(['cards.create', list.id, list.revision, body], (csrf, key) =>
      relationshipCommand('cards.create', csrf, key, { id: list.id, revision: list.revision, body }),
    async (result) => { if (result) await done(result.data.card); }, refresh);
  } };
}

function ListCardActions({ workspace, list, quick }: { workspace: Workspace; list: BoardList; quick: boolean }) {
  const [advanced, setAdvanced] = useState(false);
  const [name, setName] = useState<string>();
  const [created, setCreated] = useState<{ id: string; name: string }>();
  const [restoreFocus, setRestoreFocus] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const action = useCreateCard(list);
  const { search } = useLocation();

  useEffect(() => {
    if (!restoreFocus || action.busy) return;
    if (created) {
      const card = document.getElementById(cardOpenerId(created.id));
      card?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    trigger.current?.focus({ preventScroll: true });
    setRestoreFocus(false);
  }, [created, restoreFocus, action.busy]);

  return <div className="board-list-footer">
    <div className="board-list-card-actions">
      {quick && name !== undefined ? <QuickAddForm label="Card name" submitLabel="Create card" value={name}
        onChange={setName} busy={action.busy} problem={action.problem}
        options={() => { action.clearProblem(); setAdvanced(true); }}
        cancel={() => { action.clearProblem(); setName(undefined); setRestoreFocus(true); }}
        submit={() => void action.create({ name: name.trim(), description: null, beforeCardId: null }, (card) => {
          setName(undefined); setCreated({ id: card.id, name: card.name }); setRestoreFocus(true);
        })} />
      : <button className="workspace-button board-add-card" type="button" aria-label={'Add card to ' + list.name} ref={trigger}
        disabled={action.busy} onClick={() => { setCreated(undefined); if (quick) setName(''); else setAdvanced(true); }}>
        <WorkspaceIcon name="plus" />Add card
      </button>}
      {quick ? <details className="board-list-options">
        <summary aria-label={'List options for ' + list.name} title="List options">···</summary>
        <div className="project-actions"><ListMaintenanceButtons workspace={workspace} list={list} />
          <DeleteList workspace={workspace} list={list} /></div>
      </details> : <div className="project-actions">
        <ListMaintenanceButtons workspace={workspace} list={list} />
        <DeleteList workspace={workspace} list={list} />
      </div>}
    </div>
    {created && <p className="board-quick-notice" role="status">Added {created.name}.{' '}
      <Link to={{ pathname: cardPath(workspace.board.id, created.id), search }}>Open new card</Link></p>}
    {quick && <CardAppendTarget listId={list.id} />}
    {advanced && <CreateCardDialog workspace={workspace} list={list} initialName={name} close={() => setAdvanced(false)} />}
  </div>;
}

function NewCardPosition({ boardId, listId, value, choose }: {
  boardId: string; listId: string; value: string; choose: (value: string) => void;
}) {
  const [page, setPage] = useState<{ cards: PlacementCard[]; cursor: string | null }>();
  const [request, setRequest] = useState<{ cursor?: string }>({});
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState(false);
  const { pathname, search } = useLocation();
  const refresh = useBoardRefresh();
  useEffect(() => {
    const controller = new AbortController();
    const { cursor } = request;
    setLoading(true);
    setProblem(false);
    void anchorPage(boardId, listId, controller.signal, cursor).then((result) => {
      if (!controller.signal.aborted) {
        setPage((old) => ({ cards: cursor ? [...(old?.cards ?? []), ...result.data] : result.data, cursor: result.page.nextCursor }));
      }
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      if (error instanceof WorkspaceRequestError && error.status === 401)
        replaceBrowserLocation(workspaceSignInPath(pathname + search));
      else if (error instanceof WorkspaceRequestError && (error.status === 403 || error.status === 404)) refresh();
      else setProblem(true);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [boardId, listId, request, pathname, search, refresh]);
  return <>
    {page?.cards.length ? <label>Position<select value={value} onChange={(event) => choose(event.target.value)}>
      <option value="">At the end</option>
      {page.cards.map((card) => <option key={card.id} value={card.id}>Before {card.name}</option>)}
    </select></label> : null}
    {page?.cursor && !problem && <button className="workspace-button" type="button" disabled={loading}
      onClick={() => setRequest({ cursor: page.cursor ?? undefined })}>More positions</button>}
    {problem && <p role="alert">Positions couldn’t load. <button className="workspace-button" type="button"
      onClick={() => setRequest({ cursor: request.cursor })}>Retry</button></p>}
  </>;
}

function CreateCardDialog({ workspace, list, initialName = '', close }: {
  workspace: Workspace; list: BoardList; initialName?: string; close: () => void;
}) {
  const action = useCreateCard(list);
  const navigate = useNavigate();
  const { search } = useLocation();
  const restriction = workspace.preferences.restrictedCardType;
  const [name, setName] = useState(initialName);
  const [type, setType] = useState<'' | 'project' | 'story'>('');
  const [beforeCardId, setBeforeCardId] = useState('');

  function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    const body: NewCardBody = {
      name: name.trim(), description: null, beforeCardId: beforeCardId || null, ...(type && !restriction && { type }),
    };
    void action.create(body, async (card) => {
      close();
      await navigate({ pathname: cardPath(workspace.board.id, card.id), search });
    }, false);
  }

  return <WorkspaceDialog title="Add card" onClose={close} busy={action.busy}>
    <form className="project-form" onSubmit={create}>
      <label>Card name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={128} required autoFocus /></label>
      <label>Card type<select value={restriction ? '' : type} onChange={(event) => setType(event.target.value as typeof type)}>
        <option value="">{restriction === 'story' ? 'Story' : restriction === 'project' ? 'Project' : 'Board default'}</option>
        {!restriction && <><option value="project">Project</option><option value="story">Story</option></>}
      </select></label>
      <NewCardPosition boardId={workspace.board.id} listId={list.id} value={beforeCardId} choose={setBeforeCardId} />
      {action.problem && <p role="alert" className="workspace-problem">{action.problem}</p>}
      <button className="workspace-button workspace-button-primary" type="submit" disabled={action.busy || !name.trim()}>Create card</button>
    </form>
  </WorkspaceDialog>;
}
