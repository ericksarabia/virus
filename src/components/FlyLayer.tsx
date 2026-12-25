import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Card } from '../engine';
import CardBack from './CardBack';
import CardView from './CardView';

/** Page-absolute rectangle, so a scroll between capture and use does not skew the flight. */
export interface PageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const pageRect = (el: Element): PageRect => {
  const r = el.getBoundingClientRect();
  return { left: r.left + window.scrollX, top: r.top + window.scrollY, width: r.width, height: r.height };
};

export interface Flight {
  id: number;
  from: PageRect;
  to: PageRect;
  /** Face-up card, or null for a card back. */
  card: Card | null;
  delay?: number;
  /** What to un-hide when the card lands. */
  reveal?: { hand?: string; slot?: string; back?: string };
}

// Flying cards render at a fixed base size and scale, so their contents shrink with them.
const BASE_W = 132;
const BASE_H = 184;

function FlyingCard({ flight, onDone }: { flight: Flight; onDone: (f: Flight) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const { from, to } = flight;
    const cx = to.left + to.width / 2;
    const cy = to.top + to.height / 2;
    el.style.left = `${cx - BASE_W / 2}px`;
    el.style.top = `${cy - BASE_H / 2}px`;
    const dx = from.left + from.width / 2 - cx;
    const dy = from.top + from.height / 2 - cy;
    const sFrom = from.width / BASE_W;
    const sTo = to.width / BASE_W;
    const anim = el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${sFrom}) rotate(0deg)` },
        { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 40}px) scale(${Math.max(sFrom, sTo) * 1.08}) rotate(-6deg)`, offset: 0.55 },
        { transform: `translate(0, 0) scale(${sTo}) rotate(0deg)` },
      ],
      { duration: 560, delay: flight.delay ?? 0, easing: 'cubic-bezier(.25,.8,.3,1)', fill: 'both' },
    );
    anim.onfinish = () => onDone(flight);
    return () => anim.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} className="flying" style={{ width: BASE_W, height: BASE_H }}>
      {flight.card ? <CardView card={flight.card} /> : <CardBack />}
    </div>
  );
}

/** Rendered into <body> so page coordinates are not offset by a positioned ancestor. */
export default function FlyLayer({ flights, onDone }: { flights: Flight[]; onDone: (f: Flight) => void }) {
  return createPortal(
    <div className="fly-layer" aria-hidden>
      {flights.map((f) => (
        <FlyingCard key={f.id} flight={f} onDone={onDone} />
      ))}
    </div>,
    document.body,
  );
}
