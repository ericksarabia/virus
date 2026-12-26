import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  HAND_SIZE,
  legalPlays,
  validateAction,
  type Action,
  type Card,
  type ContagionMove,
  type GameView,
  type LogEvent,
  type SlotRef,
} from '../engine';
import type { ClientMessage, RoomView } from '../protocol';
import { describeEvent } from '../client/theme';
import { useCardDrag, type DropHit } from '../client/useCardDrag';
import CardBack from './CardBack';
import CardView from './CardView';
import FlyLayer, { pageRect, type Flight, type PageRect } from './FlyLayer';
import Hand from './Hand';
import { Deck, DiscardPile } from './Piles';
import Ship from './Ship';

interface Props {
  room: RoomView;
  send: (msg: ClientMessage) => void;
}

const sameRef = (a: SlotRef, b: SlotRef) => a.playerId === b.playerId && a.slotId === b.slotId;

/** Where opponents sit, clockwise from your left, by how many there are. */
const SEATS: Record<number, string[]> = { 1: ['top'], 2: ['left', 'right'], 3: ['left', 'top', 'right'] };

/** The card a log event shows face up while it flies (specials are rebuilt from their kind). */
function faceOf(e: LogEvent, seq: number): Card | null {
  switch (e.t) {
    case 'install':
    case 'fault':
    case 'repair':
      return e.card;
    case 'swap':
    case 'steal':
    case 'contagion':
    case 'emp':
    case 'mutiny':
      return { id: `fx-${seq}`, kind: e.t };
    default:
      return null;
  }
}

export default function Game({ room, send }: Props) {
  const g = room.game!;
  const you = room.you;
  const names = useMemo(() => new Map(room.members.map((m) => [m.id, m.name])), [room.members]);
  const name = (id: string) => names.get(id) ?? '¿?';
  const connected = (id: string) => room.members.find((m) => m.id === id)?.connected ?? false;
  const myTurn = g.turnPlayerId === you && !g.winner;
  const canPlay = myTurn && g.phase === 'play';
  const ctx = useMemo(() => ({ players: g.players, hand: g.hand }), [g]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [discardMode, setDiscardMode] = useState(false);
  const [discardSel, setDiscardSel] = useState<string[]>([]);
  const [swapFirst, setSwapFirst] = useState<SlotRef | null>(null);
  const [moves, setMoves] = useState<ContagionMove[]>([]);
  const [contagionFrom, setContagionFrom] = useState<string | null>(null);
  const [drawPending, setDrawPending] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [banner, setBanner] = useState(false);

  const resetTargets = () => {
    setSwapFirst(null);
    setMoves([]);
    setContagionFrom(null);
  };
  const resetAll = () => {
    setSelectedId(null);
    setDiscardMode(false);
    setDiscardSel([]);
    resetTargets();
  };

  // Any change of the board (a move went through) clears the current selection.
  const lastSeq = g.log.at(-1)?.seq ?? 0;
  useEffect(resetAll, [lastSeq, g.turnPlayerId]);
  useEffect(() => setDrawPending(false), [g]);

  // "Your turn" flourish.
  useEffect(() => {
    if (g.turnPlayerId !== you || g.winner) return;
    setBanner(true);
    const t = setTimeout(() => setBanner(false), 1400);
    return () => clearTimeout(t);
  }, [g.turnPlayerId, you, g.winner]);

  const selected = g.hand.find((c) => c.id === selectedId) ?? null;
  const plays = useMemo(() => (selected && canPlay ? legalPlays(ctx, you, selected) : []), [selected, canPlay, ctx, you]);
  const playable = useMemo(
    () => new Set(canPlay ? g.hand.filter((c) => legalPlays(ctx, you, c).length > 0).map((c) => c.id) : []),
    [canPlay, g.hand, ctx, you],
  );

  const act = (action: Action) => send({ type: 'action', action });
  const canDraw = myTurn && g.phase === 'draw' && !drawPending;
  const draw = () => {
    if (!canDraw) return;
    setDrawPending(true);
    act({ type: 'draw' });
  };
  const me = g.players.find((p) => p.id === you)!;

  // ---------- click targeting ----------
  const slotState = (ref: SlotRef): 'target' | 'picked' | null => {
    if (!canPlay || !selected || discardMode) return null;
    switch (selected.kind) {
      case 'fault':
      case 'steal':
        return plays.some((a) => (a.type === 'fault' || a.type === 'steal') && sameRef(a.target, ref)) ? 'target' : null;
      case 'repair':
        return ref.playerId === you && plays.some((a) => a.type === 'repair' && a.slotId === ref.slotId) ? 'target' : null;
      case 'swap':
        if (!swapFirst) return plays.some((a) => a.type === 'swap' && (sameRef(a.a, ref) || sameRef(a.b, ref))) ? 'target' : null;
        if (sameRef(swapFirst, ref)) return 'picked';
        return validateAction(ctx, you, { type: 'swap', cardId: selected.id, a: swapFirst, b: ref }) === null ? 'target' : null;
      case 'contagion': {
        if (ref.playerId === you) {
          if (contagionFrom === ref.slotId || moves.some((m) => m.fromSlotId === ref.slotId)) return 'picked';
          const canSource = plays.some((a) => a.type === 'contagion' && a.moves[0].fromSlotId === ref.slotId);
          return canSource ? 'target' : null;
        }
        if (moves.some((m) => sameRef(m.to, ref))) return 'picked';
        if (!contagionFrom) return null;
        const next = [...moves, { fromSlotId: contagionFrom, to: ref }];
        return validateAction(ctx, you, { type: 'contagion', cardId: selected.id, moves: next }) === null ? 'target' : null;
      }
      default:
        return null;
    }
  };

  const onSlot = (ref: SlotRef) => {
    if (!selected) return;
    const cardId = selected.id;
    switch (selected.kind) {
      case 'fault':
        return act({ type: 'fault', cardId, target: ref });
      case 'steal':
        return act({ type: 'steal', cardId, target: ref });
      case 'repair':
        return act({ type: 'repair', cardId, slotId: ref.slotId });
      case 'swap':
        if (!swapFirst) return setSwapFirst(ref);
        if (sameRef(swapFirst, ref)) return setSwapFirst(null);
        return act({ type: 'swap', cardId, a: swapFirst, b: ref });
      case 'contagion':
        if (ref.playerId === you) {
          const existing = moves.find((m) => m.fromSlotId === ref.slotId);
          if (existing) return setMoves(moves.filter((m) => m !== existing));
          return setContagionFrom(contagionFrom === ref.slotId ? null : ref.slotId);
        }
        if (contagionFrom) {
          setMoves([...moves, { fromSlotId: contagionFrom, to: ref }]);
          return setContagionFrom(null);
        }
        return setMoves(moves.filter((m) => !sameRef(m.to, ref)));
    }
  };

  const onCard = (id: string) => {
    if (discardMode) {
      setDiscardSel((sel) => (sel.includes(id) ? sel.filter((x) => x !== id) : sel.length < 3 ? [...sel, id] : sel));
      return;
    }
    if (!canPlay) return;
    resetTargets();
    setSelectedId(selectedId === id ? null : id);
  };

  // ---------- drag and drop ----------
  /**
   * What dropping `card` on `hit` would do, or null when it is not a legal target.
   * Swap and contagion need several picks, so a drop only records one pick.
   */
  type DropPlan = { via: 'slot' | 'ship' | 'discard'; run: () => void };
  const planDrop = (card: Card, hit: DropHit): DropPlan | null => {
    const cardId = card.id;
    const legal = (a: Action) => validateAction(ctx, you, a) === null;
    const play = (via: DropPlan['via'], a: Action): DropPlan | null => (legal(a) ? { via, run: () => act(a) } : null);
    if (hit.discard) return { via: 'discard', run: () => act({ type: 'discard', cardIds: [cardId] }) };

    if (hit.slot) {
      const ref = hit.slot;
      let plan: DropPlan | null = null;
      switch (card.kind) {
        case 'fault':
          plan = play('slot', { type: 'fault', cardId, target: ref });
          break;
        case 'steal':
          plan = play('slot', { type: 'steal', cardId, target: ref });
          break;
        case 'repair':
          plan = ref.playerId === you ? play('slot', { type: 'repair', cardId, slotId: ref.slotId }) : null;
          break;
        case 'swap':
          if (swapFirst && !sameRef(swapFirst, ref)) plan = play('slot', { type: 'swap', cardId, a: swapFirst, b: ref });
          else if (!swapFirst && legalPlays(ctx, you, card).some((a) => a.type === 'swap' && (sameRef(a.a, ref) || sameRef(a.b, ref))))
            plan = { via: 'slot', run: () => setSwapFirst(ref) };
          break;
        case 'contagion': {
          if (ref.playerId === you) {
            const canSource = legalPlays(ctx, you, card).some((a) => a.type === 'contagion' && a.moves[0].fromSlotId === ref.slotId);
            if (canSource && !moves.some((m) => m.fromSlotId === ref.slotId)) plan = { via: 'slot', run: () => setContagionFrom(ref.slotId) };
            break;
          }
          // Dropping on a rival picks a matching infected component of yours automatically.
          const sources = contagionFrom ? [contagionFrom] : me.body.map((s) => s.module.id).filter((id) => !moves.some((m) => m.fromSlotId === id));
          const from = sources.find((id) => legal({ type: 'contagion', cardId, moves: [...moves, { fromSlotId: id, to: ref }] }));
          if (from)
            plan = {
              via: 'slot',
              run: () => {
                setMoves([...moves, { fromSlotId: from, to: ref }]);
                setContagionFrom(null);
              },
            };
          break;
        }
      }
      if (plan) return plan;
    }

    if (hit.shipId) {
      if (card.kind === 'module' && hit.shipId === you) return play('ship', { type: 'install', cardId });
      if (card.kind === 'emp') return play('ship', { type: 'emp', cardId });
      if (card.kind === 'mutiny' && hit.shipId !== you) return play('ship', { type: 'mutiny', cardId, targetPlayerId: hit.shipId });
    }
    return null;
  };

  /** Where each card was let go, so its flight starts there instead of back in the hand. */
  const dropRects = useRef(new Map<string, PageRect>());
  const [hover, setHover] = useState<DropHit | null>(null);
  const drag = useCardDrag({
    enabled: canPlay && !discardMode,
    onStart: (cardId) => {
      if (cardId !== selectedId) {
        resetTargets();
        setSelectedId(cardId);
      }
    },
    onHover: setHover,
    onDrop: (cardId, hit) => {
      setHover(null);
      const ghost = document.querySelector('.drag-ghost');
      if (ghost) dropRects.current.set(cardId, pageRect(ghost));
      const card = g.hand.find((c) => c.id === cardId);
      if (card) planDrop(card, hit)?.run();
    },
    onCancel: () => setHover(null),
  });
  // Pull a card off the deck by dragging it anywhere away from the deck.
  const deckDrag = useCardDrag({
    enabled: canDraw,
    onStart: () => {},
    onHover: () => {},
    onDrop: (_, hit) => {
      if (!hit.deck) draw();
    },
    onCancel: () => {},
  });

  const dragCard = g.hand.find((c) => c.id === drag.dragId) ?? null;
  const hoverPlan = dragCard && hover ? planDrop(dragCard, hover) : null;
  const shipDropZone = (playerId: string) => !!dragCard && planDrop(dragCard, { shipId: playerId }) !== null;

  // ---------- animations ----------
  const [flights, setFlights] = useState<Flight[]>([]);
  const [hiddenHand, setHiddenHand] = useState<Set<string>>(new Set());
  const [hiddenSlots, setHiddenSlots] = useState<Set<string>>(new Set());
  const [backsInFlight, setBacksInFlight] = useState<Record<string, number>>({});
  const flightSeq = useRef(0);
  const prevView = useRef<GameView | null>(null);
  const handRects = useRef(new Map<string, PageRect>());
  const slotRects = useRef(new Map<string, PageRect>());

  // Compare with the previous state and fly cards between deck, hands, table and discard pile.
  useLayoutEffect(() => {
    const prev = prevView.current;
    prevView.current = g;
    if (!prev || prev === g) return;
    const prevSeq = prev.log.at(-1)?.seq ?? 0;
    if ((g.log.at(-1)?.seq ?? 0) < prevSeq) return; // a rematch started

    const rectOf = (sel: string) => {
      const el = document.querySelector(sel);
      return el ? pageRect(el) : null;
    };
    const deckR = rectOf('[data-deck]');
    const discardR = rectOf('[data-discard-pile]');
    const events = g.log.filter((l) => l.seq > prevSeq);
    const out: Omit<Flight, 'id'>[] = [];
    const hideHand: string[] = [];
    const hideSlots: string[] = [];
    const backs: Record<string, number> = {};

    /** Where a card that left a hand ended up. */
    const destination = (card: Card): { rect: PageRect | null; slot?: string } => {
      for (const { event: e } of events) {
        if (e.t === 'install' && e.card.id === card.id) return { rect: rectOf(`[data-slot-id="${card.id}"]`), slot: card.id };
        if (e.t === 'fault' && e.card.id === card.id)
          return e.result === 'infected' ? { rect: rectOf(`[data-slot-id="${e.module.id}"]`) } : { rect: discardR };
        if (e.t === 'repair' && e.card.id === card.id)
          return e.result === 'repaired' ? { rect: discardR } : { rect: rectOf(`[data-slot-id="${e.module.id}"]`) };
      }
      return { rect: discardR };
    };
    const fly = (from: PageRect | null, card: Card | null, delay = 0) => {
      if (!from) return;
      const d = card ? destination(card) : { rect: discardR };
      if (!d.rect) return;
      out.push({ from, to: d.rect, card, delay, reveal: d.slot ? { slot: d.slot } : undefined });
      if (d.slot) hideSlots.push(d.slot);
    };

    // Your hand: new cards come from the deck, played ones go to their target.
    const before = new Set(prev.hand.map((c) => c.id));
    const now = new Set(g.hand.map((c) => c.id));
    g.hand
      .filter((c) => !before.has(c.id))
      .forEach((c, i) => {
        const to = rectOf(`[data-hand-card="${c.id}"]`);
        if (!deckR || !to) return;
        out.push({ from: deckR, to, card: c, delay: i * 140, reveal: { hand: c.id } });
        hideHand.push(c.id);
      });
    prev.hand.filter((c) => !now.has(c.id)).forEach((c, i) => fly(dropRects.current.get(c.id) ?? handRects.current.get(c.id) ?? null, c, i * 90));
    dropRects.current.clear();

    // Opponents: card backs from the deck when they draw; their plays fly face up.
    for (const p of g.players) {
      if (p.id === you) continue;
      const was = prev.players.find((x) => x.id === p.id);
      const handR = rectOf(`[data-hand-of="${p.id}"]`);
      if (!was || !handR) continue;
      const delta = p.handCount - was.handCount;
      if (delta > 0 && deckR) {
        for (let i = 0; i < delta; i++) out.push({ from: deckR, to: handR, card: null, delay: i * 140, reveal: { back: p.id } });
        backs[p.id] = delta;
      } else if (delta < 0) {
        let left = -delta;
        for (const { event, seq } of events) {
          if (event.p !== p.id || left === 0) continue;
          const face = faceOf(event, seq);
          if (!face) continue;
          fly(handR, face);
          left--;
        }
        for (let i = 0; i < left; i++) fly(handR, null, i * 90);
      }
    }

    // Slide components that moved (steal, swap, mutiny, re-layout) and hand cards that shifted.
    const slide = (selector: string, attr: string, rects: Map<string, PageRect>, skip: string[]) => {
      document.querySelectorAll<HTMLElement>(selector).forEach((el) => {
        const id = el.getAttribute(attr)!;
        const old = rects.get(id);
        if (!old || skip.includes(id)) return;
        const r = pageRect(el);
        const dx = old.left - r.left;
        const dy = old.top - r.top;
        if (Math.hypot(dx, dy) > 3)
          el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }], { duration: 480, easing: 'cubic-bezier(.25,.8,.3,1)' });
      });
    };
    slide('[data-slot-id]', 'data-slot-id', slotRects.current, hideSlots);
    slide('[data-hand-card]', 'data-hand-card', handRects.current, hideHand);

    if (out.length) setFlights((f) => [...f, ...out.map((o) => ({ ...o, id: ++flightSeq.current }))]);
    if (hideHand.length) setHiddenHand((s) => new Set([...s, ...hideHand]));
    if (hideSlots.length) setHiddenSlots((s) => new Set([...s, ...hideSlots]));
    if (Object.keys(backs).length)
      setBacksInFlight((b) => {
        const next = { ...b };
        for (const [id, n] of Object.entries(backs)) next[id] = (next[id] ?? 0) + n;
        return next;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g]);

  // Remember where everything is after each render, for the next comparison.
  useLayoutEffect(() => {
    const measure = (selector: string, attr: string) =>
      new Map([...document.querySelectorAll(selector)].map((el) => [el.getAttribute(attr)!, pageRect(el)]));
    handRects.current = measure('[data-hand-card]', 'data-hand-card');
    slotRects.current = measure('[data-slot-id]', 'data-slot-id');
  });

  const landed = (f: Flight) => {
    setFlights((all) => all.filter((x) => x.id !== f.id));
    const { hand, slot, back } = f.reveal ?? {};
    if (hand)
      setHiddenHand((s) => {
        const n = new Set(s);
        n.delete(hand);
        return n;
      });
    if (slot)
      setHiddenSlots((s) => {
        const n = new Set(s);
        n.delete(slot);
        return n;
      });
    if (back) setBacksInFlight((b) => ({ ...b, [back]: Math.max(0, (b[back] ?? 0) - 1) }));
  };

  // ---------- layout ----------
  const myIndex = g.players.indexOf(me);
  const opponents = [...g.players.slice(myIndex + 1), ...g.players.slice(0, myIndex)];
  const seats = SEATS[opponents.length] ?? SEATS[3];
  const lastEvent = g.log.at(-1);

  const shipProps = (p: (typeof g.players)[number]) => ({
    player: p,
    name: name(p.id),
    connected: connected(p.id),
    isYou: p.id === you,
    isTurn: p.id === g.turnPlayerId && !g.winner,
    isWinner: p.id === g.winner,
    slotState,
    onSlot,
    shipTarget: !!selected && selected.kind === 'mutiny' && plays.some((a) => a.type === 'mutiny' && a.targetPlayerId === p.id),
    onShip: () => selected && act({ type: 'mutiny', cardId: selected.id, targetPlayerId: p.id }),
    dropZone: shipDropZone(p.id),
    hoverSlotId: hoverPlan?.via === 'slot' && hover?.slot?.playerId === p.id ? hover.slot.slotId : null,
    hoverShip: hoverPlan?.via === 'ship' && hover?.shipId === p.id,
    hiddenSlots,
    backsInFlight: backsInFlight[p.id] ?? 0,
  });

  return (
    <div className={`table seats-${opponents.length}${dragCard || deckDrag.dragId ? ' is-dragging' : ''}`}>
      {opponents.map((p, i) => (
        <div key={p.id} className={`seat seat-${seats[i]}`}>
          <Ship {...shipProps(p)} compact />
        </div>
      ))}

      <div className="center">
        <div className="piles">
          <Deck count={g.deckCount} canDraw={canDraw} onDraw={draw} bind={deckDrag.bind('deck')} />
          <DiscardPile
            count={g.discardCount}
            ready={!!dragCard}
            hover={hoverPlan?.via === 'discard'}
            onClick={discardMode && discardSel.length > 0 ? () => act({ type: 'discard', cardIds: discardSel }) : undefined}
          />
        </div>
      </div>

      <div className="me">
        <Ship {...shipProps(me)} />
        <Hand
          cards={g.hand}
          isSelected={(id) => (discardMode ? discardSel.includes(id) : id === selectedId)}
          isDimmed={(id) => canPlay && !discardMode && !playable.has(id)}
          draggingId={drag.dragId}
          hidden={hiddenHand}
          draggable={canPlay && !discardMode}
          discarding={discardMode}
          onCard={onCard}
          bind={drag.bind}
        />
        <Hint
          room={room}
          send={send}
          myTurn={myTurn}
          phase={g.phase}
          toDraw={HAND_SIZE - g.hand.length}
          selected={selected}
          plays={plays}
          discardMode={discardMode}
          discardSel={discardSel}
          swapFirst={swapFirst}
          moves={moves}
          contagionFrom={contagionFrom}
          myName={name(you)}
          news={
            lastEvent ? (
              <span className="hint-news" key={lastEvent.seq}>
                {describeEvent(lastEvent.event, name)}
              </span>
            ) : (
              <span className="hint-news">Empieza {g.turnPlayerId === you ? 'tú' : name(g.turnPlayerId)}.</span>
            )
          }
          turnName={name(g.turnPlayerId)}
          turnConnected={connected(g.turnPlayerId)}
          onPlay={act}
          onDiscardMode={() => {
            resetAll();
            setDiscardMode(true);
          }}
          onCancel={resetAll}
        />
      </div>

      <TopbarButton>
        <button className="log-toggle" onClick={() => setLogOpen(!logOpen)} aria-expanded={logOpen} title="Historial">
          📜
        </button>
      </TopbarButton>
      {logOpen && (
        <aside className="log-drawer">
          <header>
            <b>Historial</b>
            <button className="btn ghost small" onClick={() => setLogOpen(false)}>
              ✕
            </button>
          </header>
          <ol className="log">
            {[...g.log].reverse().map((l) => (
              <li key={l.seq}>{describeEvent(l.event, name)}</li>
            ))}
          </ol>
        </aside>
      )}

      {dragCard && (
        <div className={`drag-ghost${hoverPlan ? ' over-target' : ''}`} ref={drag.ghostRef} aria-hidden>
          <CardView card={dragCard} />
        </div>
      )}
      {deckDrag.dragId && (
        <div className="drag-ghost" ref={deckDrag.ghostRef} aria-hidden>
          <CardBack />
        </div>
      )}
      <FlyLayer flights={flights} onDone={landed} />

      {banner && g.phase === 'play' && (
        <div className="turn-banner" aria-live="polite">
          ¡Tu turno!
        </div>
      )}

      {g.winner && (
        <div className="winner-banner">
          <p className="winner-title">🏆 {g.winner === you ? '¡Ganaste!' : `${name(g.winner)} gana`}</p>
          {room.hostId === you ? (
            <button className="btn primary big" onClick={() => send({ type: 'rematch' })}>
              Revancha
            </button>
          ) : (
            <p className="muted">Esperando a que el anfitrión inicie la revancha…</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Renders into the room's top bar when it exists. */
function TopbarButton({ children }: { children: React.ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById('topbar-actions')), []);
  return slot ? createPortal(children, slot) : null;
}

interface HintProps {
  room: RoomView;
  send: (msg: ClientMessage) => void;
  myTurn: boolean;
  phase: 'play' | 'draw';
  toDraw: number;
  selected: Card | null;
  plays: Action[];
  discardMode: boolean;
  discardSel: string[];
  swapFirst: SlotRef | null;
  moves: ContagionMove[];
  contagionFrom: string | null;
  myName: string;
  /** The last thing that happened at the table: the bar's first line. */
  news: ReactNode;
  turnName: string;
  turnConnected: boolean;
  onPlay: (a: Action) => void;
  onDiscardMode: () => void;
  onCancel: () => void;
}

/** One line telling you what to do now, plus the buttons for it. */
function Hint(p: HintProps) {
  // Your name leads the bar: it replaces the header of your computer.
  const who = (
    <>
      {p.news}
      <span className={`hint-who${p.myTurn ? ' turn' : ''}`}>
        {p.myName}
        <small> (tú)</small>
      </span>
    </>
  );
  if (p.room.game!.winner) return <div className="hint">{who}</div>;

  if (!p.myTurn) {
    return (
      <div className="hint">
        {who}
        <span>
          Turno de <b>{p.turnName}</b>
          {!p.turnConnected && ' (desconectado)'}
        </span>
        {!p.turnConnected && p.room.hostId === p.room.you && (
          <button className="btn small" onClick={() => p.send({ type: 'skip' })}>
            Saltar su turno
          </button>
        )}
      </div>
    );
  }

  if (p.phase === 'draw') {
    return (
      <div className="hint mine">
        {who}
        <span>
          👉 Toma {p.toDraw} carta{p.toDraw === 1 ? '' : 's'} del mazo
        </span>
      </div>
    );
  }

  const cancel = (
    <button className="btn ghost small" onClick={p.onCancel}>
      Cancelar
    </button>
  );

  if (p.discardMode) {
    return (
      <div className="hint mine">
        {who}
        <span>Elige de 1 a 3 cartas y tíralas al descarte</span>
        <button className="btn primary small" disabled={p.discardSel.length === 0} onClick={() => p.onPlay({ type: 'discard', cardIds: p.discardSel })}>
          Descartar ({p.discardSel.length})
        </button>
        {cancel}
      </div>
    );
  }

  const card = p.selected;
  if (!card) {
    return (
      <div className="hint mine">
        {who}
        <span>
          <b>Tu turno:</b> arrastra una carta a su objetivo o al descarte
        </span>
        <button className="btn small" onClick={p.onDiscardMode}>
          Descartar varias
        </button>
      </div>
    );
  }

  if (p.plays.length === 0) {
    return (
      <div className="hint mine">
        {who}
        <span>Esta carta no tiene jugada ahora: tírala al descarte</span>
        <button className="btn small" onClick={() => p.onPlay({ type: 'discard', cardIds: [card.id] })}>
          Descartarla
        </button>
        {cancel}
      </div>
    );
  }

  const hints: Record<string, string> = {
    module: 'Ponla en tu computadora',
    emp: 'Suéltala en la mesa para provocar el apagón',
    fault: 'Suéltala sobre un componente rival',
    repair: 'Suéltala sobre un componente tuyo',
    steal: 'Suéltala sobre el componente que quieres hackear',
    swap: p.swapFirst ? 'Ahora el componente por el que lo cambias' : 'Elige el primer componente del cambio',
    contagion: p.contagionFrom ? 'Elige un componente rival limpio' : 'Suéltala sobre componentes rivales para pasarles tus virus',
    mutiny: 'Suéltala sobre la computadora con la que cambias',
  };

  return (
    <div className="hint mine">
      {who}
      <span>{hints[card.kind]}</span>
      {card.kind === 'module' && (
        <button className="btn primary small" onClick={() => p.onPlay({ type: 'install', cardId: card.id })}>
          Instalar
        </button>
      )}
      {card.kind === 'emp' && (
        <button className="btn primary small" onClick={() => p.onPlay({ type: 'emp', cardId: card.id })}>
          Apagón
        </button>
      )}
      {card.kind === 'contagion' && (
        <button className="btn primary small" disabled={p.moves.length === 0} onClick={() => p.onPlay({ type: 'contagion', cardId: card.id, moves: p.moves })}>
          Propagar ({p.moves.length})
        </button>
      )}
      {cancel}
    </div>
  );
}
