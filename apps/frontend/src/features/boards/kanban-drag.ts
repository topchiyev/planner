import { createContext, useEffect, useRef, useState } from 'react';
import type { DragEndEvent, DragMoveEvent, DragStartEvent } from '@dnd-kit/react';

export const cardDrag = 'card-placement';
export const listDrag = 'list-placement';
export const listEnd = 'list-end';
export const beforeList = (id: string) => 'before-' + id;
export const beforeCard = (id: string) => 'before-card-' + id;
export const listCardEnd = (id: string) => 'append-card-' + id;

type Point = { x: number; y: number };
type CardTarget = { key: string; listId: string; beforeCardId: string | null };
type ListTarget = { key: string; beforeListId: string | null };
type Target = CardTarget | ListTarget;
type Gesture = { type: typeof cardDrag | typeof listDrag; id: string; point: Point };

function hit(lane: HTMLElement, point: Point) {
  const element = document.elementFromPoint(point.x, point.y);
  return element && lane.contains(element) ? element : null;
}

function destination(lane: HTMLElement, gesture: Gesture): Target | null {
  const element = hit(lane, gesture.point);
  if (!element) return null;
  if (gesture.type === listDrag) {
    if (element.closest('[data-list-append]')) return { key: listEnd, beforeListId: null };
    const column = element.closest<HTMLElement>('[data-kanban-list]');
    const listId = column?.dataset.kanbanList;
    return listId && listId !== gesture.id ? { key: beforeList(listId), beforeListId: listId } : null;
  }
  const end = element.closest<HTMLElement>('[data-card-append]')?.dataset.cardAppend;
  if (end) return { key: listCardEnd(end), listId: end, beforeCardId: null };
  const tile = element.closest<HTMLElement>('[data-kanban-card]');
  const listId = tile?.closest<HTMLElement>('[data-kanban-list]')?.dataset.kanbanList;
  if (!tile || !listId) return null;
  const rect = tile.getBoundingClientRect();
  let anchor: HTMLElement | null = gesture.point.y < rect.top + rect.height / 2 ? tile : tile.nextElementSibling as HTMLElement | null;
  if (anchor?.dataset.kanbanCard === gesture.id) anchor = anchor.nextElementSibling as HTMLElement | null;
  const cardId = anchor?.dataset.kanbanCard;
  // The actual end of a paged or filtered list is a separate, explicit target.
  return cardId ? { key: beforeCard(cardId), listId, beforeCardId: cardId } : null;
}

function edge(position: number, start: number, end: number, elapsed: number) {
  const margin = Math.min(60, (end - start) / 4);
  if (margin <= 0 || position < start || position >= end) return 0;
  const speed = (power: number) => Math.round(24 * power * power * elapsed);
  if (position < start + margin) return -speed((start + margin - position) / margin);
  return position > end - margin ? speed((position - end + margin) / margin) : 0;
}

function dragPoint(event: DragStartEvent | DragMoveEvent | DragEndEvent) {
  const native = event.nativeEvent;
  return native instanceof PointerEvent ? { x: native.clientX, y: native.clientY } : event.operation.position.current;
}

export function useKanbanDrag(enabled: boolean) {
  const lane = useRef<HTMLDivElement>(null);
  const active = useRef<Gesture | null>(null);
  const frame = useRef<number>(0);
  const [target, setTarget] = useState<string>();

  function stop() {
    cancelAnimationFrame(frame.current);
    active.current = null;
    setTarget(undefined);
  }

  useEffect(() => {
    if (!enabled) stop();
    return () => { cancelAnimationFrame(frame.current); active.current = null; };
  }, [enabled]);

  function start(event: DragStartEvent) {
    const { source } = event.operation;
    if (!enabled || !lane.current || !source || typeof source.id !== 'string' || (source.type !== listDrag && source.type !== cardDrag)) return;
    stop();
    active.current = { type: source.type, id: source.type === cardDrag ? source.id.slice('card-'.length) : source.id, point: dragPoint(event) };
    let last = performance.now();
    function step(now: number) {
      const container = lane.current;
      const gesture = active.current;
      if (!gesture || !container?.clientWidth) { stop(); return; }
      const elapsed = Math.min(2, (now - last) / (1000 / 60));
      const bounds = container.getBoundingClientRect();
      const { x, y } = gesture.point;
      if (y >= Math.max(0, bounds.top) && y < Math.min(innerHeight, bounds.bottom)) {
        container.scrollLeft += edge(x, Math.max(0, bounds.left), Math.min(innerWidth, bounds.left + container.clientWidth), elapsed);
      }
      if (gesture.type === cardDrag) {
        const column = hit(container, gesture.point)?.closest<HTMLElement>('.board-column-scroll');
        if (column) {
          const box = column.getBoundingClientRect();
          column.scrollTop += edge(y, Math.max(0, box.top), Math.min(innerHeight, box.top + column.clientHeight), elapsed);
        }
      }
      setTarget(destination(container, gesture)?.key);
      last = now;
      frame.current = requestAnimationFrame(step);
    }
    frame.current = requestAnimationFrame(step);
  }

  return { lane, target, start, stop, move(event: DragMoveEvent) {
    if (active.current) active.current.point = dragPoint(event);
  }, resolve(event: DragEndEvent) {
    const gesture = active.current;
    return !event.canceled && lane.current && gesture ? destination(lane.current, { ...gesture, point: dragPoint(event) }) : null;
  } };
}

export const KanbanDragContext = createContext<Pick<ReturnType<typeof useKanbanDrag>, 'target' | 'resolve'> | null>(null);
