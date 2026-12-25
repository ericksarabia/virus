import { useCallback, useEffect, useRef, useState } from 'react';
import type { SlotRef } from '../engine';

/** What sits under the pointer, read from data attributes on the board. */
export interface DropHit {
  slot?: SlotRef;
  shipId?: string;
  discard?: boolean;
  deck?: boolean;
  hand?: boolean;
}

const DRAG_THRESHOLD = 6;
const EDGE = 70;
const MAX_SCROLL_SPEED = 14;

export function hitTest(x: number, y: number): DropHit {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  if (!el) return {};
  const slot = el.closest<HTMLElement>('[data-slot-id]');
  const ship = el.closest<HTMLElement>('[data-ship-id]');
  return {
    slot: slot ? { playerId: slot.dataset.playerId!, slotId: slot.dataset.slotId! } : undefined,
    shipId: ship?.dataset.shipId,
    discard: !!el.closest('[data-drop-discard]'),
    deck: !!el.closest('[data-deck]'),
    hand: !!el.closest('[data-drop-hand]'),
  };
}

export const hitKey = (h: DropHit | null) => (h ? `${h.slot?.playerId}:${h.slot?.slotId}|${h.shipId}|${h.discard}|${h.deck}|${h.hand}` : '');

interface Options {
  enabled: boolean;
  onStart: (cardId: string) => void;
  onHover: (hit: DropHit) => void;
  onDrop: (cardId: string, hit: DropHit) => void;
  onCancel: () => void;
}

interface Pending {
  cardId: string;
  pointerId: number;
  startX: number;
  startY: number;
  offX: number;
  offY: number;
  width: number;
  dragging: boolean;
}

/**
 * Drag cards with Pointer Events so mouse and touch behave the same.
 * A press that does not move past the threshold stays a normal click.
 */
export function useCardDrag(opts: Options) {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const [dragId, setDragId] = useState<string | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const pending = useRef<Pending | null>(null);
  const pos = useRef({ x: 0, y: 0 });
  const lastHit = useRef('');
  const suppressClick = useRef(false);
  const scrollSpeed = useRef(0);
  const raf = useRef(0);

  const placeGhost = useCallback(() => {
    const p = pending.current;
    const g = ghostRef.current;
    if (!p || !g) return;
    g.style.width = `${p.width}px`;
    g.style.transform = `translate(${pos.current.x - p.offX}px, ${pos.current.y - p.offY}px) rotate(-4deg) scale(1.06)`;
  }, []);

  // Position the ghost as soon as it mounts.
  const setGhost = useCallback(
    (el: HTMLDivElement | null) => {
      ghostRef.current = el;
      placeGhost();
    },
    [placeGhost],
  );

  const report = useCallback(() => {
    const hit = hitTest(pos.current.x, pos.current.y);
    const key = hitKey(hit);
    if (key !== lastHit.current) {
      lastHit.current = key;
      optsRef.current.onHover(hit);
    }
  }, []);

  // Scroll the page while dragging near the top/bottom edge, so far targets are reachable on phones.
  const scrollLoop = useCallback(() => {
    if (!pending.current?.dragging) return;
    if (scrollSpeed.current !== 0) {
      window.scrollBy(0, scrollSpeed.current);
      report();
    }
    raf.current = requestAnimationFrame(scrollLoop);
  }, [report]);

  // Listeners are created once so removeEventListener always matches what was added.
  const listeners = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: (e: PointerEvent) => void } | null>(null);

  const end = useCallback((drop: boolean) => {
    const p = pending.current;
    pending.current = null;
    cancelAnimationFrame(raf.current);
    const l = listeners.current;
    if (l) {
      window.removeEventListener('pointermove', l.move);
      window.removeEventListener('pointerup', l.up);
      window.removeEventListener('pointercancel', l.cancel);
    }
    if (!p?.dragging) return;
    // The browser only fires a click when the pointer is released over the card it started on,
    // and then synchronously after pointerup: swallow that one, never a later real click.
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 0);
    setDragId(null);
    lastHit.current = '';
    if (drop) optsRef.current.onDrop(p.cardId, hitTest(pos.current.x, pos.current.y));
    else optsRef.current.onCancel();
  }, []);

  listeners.current ??= {
    move: (e) => {
      const p = pending.current;
      if (!p || e.pointerId !== p.pointerId) return;
      pos.current = { x: e.clientX, y: e.clientY };
      if (!p.dragging) {
        if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < DRAG_THRESHOLD) return;
        p.dragging = true;
        optsRef.current.onStart(p.cardId);
        setDragId(p.cardId);
        raf.current = requestAnimationFrame(scrollLoop);
      }
      e.preventDefault();
      const h = window.innerHeight;
      scrollSpeed.current =
        e.clientY < EDGE ? -MAX_SCROLL_SPEED * (1 - e.clientY / EDGE) : e.clientY > h - EDGE ? MAX_SCROLL_SPEED * (1 - (h - e.clientY) / EDGE) : 0;
      placeGhost();
      report();
    },
    up: (e) => {
      if (pending.current && e.pointerId === pending.current.pointerId) end(true);
    },
    cancel: (e) => {
      if (pending.current && e.pointerId === pending.current.pointerId) end(false);
    },
  };

  useEffect(() => () => end(false), [end]);

  const bind = (cardId: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (!optsRef.current.enabled || e.button !== 0 || pending.current) return;
      const rect = e.currentTarget.getBoundingClientRect();
      pending.current = {
        cardId,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        offX: e.clientX - rect.left,
        offY: e.clientY - rect.top,
        width: rect.width,
        dragging: false,
      };
      pos.current = { x: e.clientX, y: e.clientY };
      const l = listeners.current!;
      window.addEventListener('pointermove', l.move, { passive: false });
      window.addEventListener('pointerup', l.up);
      window.addEventListener('pointercancel', l.cancel);
    },
    /** Swallows the click the browser fires right after a drag ends. */
    onClickCapture: (e: React.MouseEvent) => {
      if (suppressClick.current) {
        suppressClick.current = false;
        e.stopPropagation();
        e.preventDefault();
      }
    },
  });

  return { dragId, bind, ghostRef: setGhost };
}
