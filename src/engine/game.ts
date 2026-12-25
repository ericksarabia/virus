import { buildDeck, shuffle } from './deck';
import { HAND_SIZE, MAX_PLAYERS, MIN_PLAYERS, faultsOf, hasWon, repairsOf, validateAction } from './rules';
import type { Action, Card, FaultCard, GameState, LogEvent, ModuleCard, PlayerState, RepairCard, Rng, Slot, SlotRef } from './types';

const LOG_LIMIT = 60;

export function createGame(playerIds: string[], rng: Rng): GameState {
  if (playerIds.length < MIN_PLAYERS || playerIds.length > MAX_PLAYERS) {
    throw new Error(`A game needs ${MIN_PLAYERS}-${MAX_PLAYERS} players`);
  }
  const deck = shuffle(buildDeck(), rng);
  const players: PlayerState[] = playerIds.map((id) => ({ id, hand: deck.splice(0, HAND_SIZE), body: [] }));
  return {
    players,
    deck,
    discard: [],
    turn: Math.floor(rng() * players.length),
    phase: 'play',
    winner: null,
    log: [],
    seq: 0,
  };
}

export type StepResult = { ok: true; state: GameState } | { ok: false; error: string };

/** Validates and applies one turn for `actorId`. Never mutates the input state. */
export function applyAction(prev: GameState, actorId: string, action: Action, rng: Rng): StepResult {
  if (prev.winner) return { ok: false, error: 'La partida ya terminó.' };
  const current = prev.players[prev.turn];
  if (current.id !== actorId) return { ok: false, error: 'No es tu turno.' };

  if (prev.phase === 'draw') {
    if (action.type !== 'draw') return { ok: false, error: 'Toma cartas del mazo hasta tener 3.' };
    const state: GameState = structuredClone(prev);
    const actor = state.players[state.turn];
    drawOne(state, actor, rng);
    if (actor.hand.length >= HAND_SIZE || !canDraw(state)) advanceTurn(state);
    return { ok: true, state };
  }
  if (action.type === 'draw') return { ok: false, error: 'Primero juega o descarta.' };

  const error = validateAction({ players: prev.players, hand: current.hand }, actorId, action);
  if (error) return { ok: false, error };

  const state: GameState = structuredClone(prev);
  const actor = state.players[state.turn];
  const player = (id: string) => state.players.find((p) => p.id === id)!;
  const slotIndex = (ref: SlotRef) => player(ref.playerId).body.findIndex((s) => s.module.id === ref.slotId);
  const log = (event: LogEvent) => pushLog(state, event);

  if (action.type === 'discard') {
    const ids = new Set(action.cardIds);
    state.discard.push(...actor.hand.filter((c) => ids.has(c.id)));
    actor.hand = actor.hand.filter((c) => !ids.has(c.id));
    log({ t: 'discard', p: actor.id, count: ids.size });
  } else {
    const card = takeFromHand(actor, action.cardId);
    switch (action.type) {
      case 'install': {
        actor.body.push({ module: card as ModuleCard, attachments: [] });
        log({ t: 'install', p: actor.id, card: card as ModuleCard });
        break;
      }
      case 'fault': {
        const target = player(action.target.playerId);
        const i = slotIndex(action.target);
        const slot = target.body[i];
        const fault = card as FaultCard;
        let result: 'infected' | 'destroyed' | 'neutralized';
        if (repairsOf(slot).length === 1) {
          state.discard.push(fault, ...slot.attachments);
          slot.attachments = [];
          result = 'neutralized';
        } else if (faultsOf(slot).length === 1) {
          state.discard.push(fault, slot.module, ...slot.attachments);
          target.body.splice(i, 1);
          result = 'destroyed';
        } else {
          slot.attachments.push(fault);
          result = 'infected';
        }
        log({ t: 'fault', p: actor.id, target: target.id, module: slot.module, card: fault, result });
        break;
      }
      case 'repair': {
        const slot = actor.body.find((s) => s.module.id === action.slotId)!;
        const repair = card as RepairCard;
        let result: 'repaired' | 'protected' | 'immunized';
        if (faultsOf(slot).length === 1) {
          state.discard.push(repair, ...slot.attachments);
          slot.attachments = [];
          result = 'repaired';
        } else {
          slot.attachments.push(repair);
          result = slot.attachments.length >= 2 ? 'immunized' : 'protected';
        }
        log({ t: 'repair', p: actor.id, module: slot.module, card: repair, result });
        break;
      }
      case 'swap': {
        const pa = player(action.a.playerId);
        const pb = player(action.b.playerId);
        const ia = slotIndex(action.a);
        const ib = slotIndex(action.b);
        const sa = pa.body[ia];
        const sb = pb.body[ib];
        pa.body[ia] = sb;
        pb.body[ib] = sa;
        state.discard.push(card);
        log({ t: 'swap', p: actor.id, a: { player: pa.id, module: sa.module }, b: { player: pb.id, module: sb.module } });
        break;
      }
      case 'steal': {
        const victim = player(action.target.playerId);
        const [slot] = victim.body.splice(slotIndex(action.target), 1);
        actor.body.push(slot);
        state.discard.push(card);
        log({ t: 'steal', p: actor.id, from: victim.id, module: slot.module });
        break;
      }
      case 'contagion': {
        const moved: { to: string; module: ModuleCard }[] = [];
        for (const m of action.moves) {
          const src = actor.body.find((s) => s.module.id === m.fromSlotId)!;
          const dst = player(m.to.playerId).body[slotIndex(m.to)];
          dst.attachments.push(...src.attachments);
          src.attachments = [];
          moved.push({ to: m.to.playerId, module: dst.module });
        }
        state.discard.push(card);
        log({ t: 'contagion', p: actor.id, moves: moved });
        break;
      }
      case 'emp': {
        for (const p of state.players) {
          if (p.id === actor.id) continue;
          state.discard.push(...p.hand);
          p.hand = [];
        }
        state.discard.push(card);
        log({ t: 'emp', p: actor.id });
        break;
      }
      case 'mutiny': {
        const other = player(action.targetPlayerId);
        const body: Slot[] = actor.body;
        actor.body = other.body;
        other.body = body;
        state.discard.push(card);
        log({ t: 'mutiny', p: actor.id, target: other.id });
        break;
      }
    }
  }

  if (checkWinner(state, actor.id)) return { ok: true, state };
  if (actor.hand.length < HAND_SIZE && canDraw(state)) state.phase = 'draw';
  else advanceTurn(state);
  return { ok: true, state };
}

/** Ends the current player's turn without acting (e.g. they left). They still refill their hand. */
export function skipTurn(prev: GameState, rng: Rng): GameState {
  const state: GameState = structuredClone(prev);
  if (state.winner) return state;
  const p = state.players[state.turn];
  drawUpTo(state, p, rng);
  pushLog(state, { t: 'skipped', p: p.id });
  advanceTurn(state);
  return state;
}

function takeFromHand(p: PlayerState, cardId: string): Card {
  const i = p.hand.findIndex((c) => c.id === cardId);
  return p.hand.splice(i, 1)[0];
}

function pushLog(state: GameState, event: LogEvent) {
  state.seq += 1;
  state.log.push({ seq: state.seq, event });
  if (state.log.length > LOG_LIMIT) state.log.splice(0, state.log.length - LOG_LIMIT);
}

const canDraw = (state: GameState) => state.deck.length + state.discard.length > 0;

/** Takes the top card; an empty deck is rebuilt from the shuffled discard pile. */
function drawOne(state: GameState, p: PlayerState, rng: Rng): boolean {
  if (state.deck.length === 0) {
    if (state.discard.length === 0) return false;
    state.deck = shuffle(state.discard, rng);
    state.discard = [];
  }
  p.hand.push(state.deck.pop()!);
  return true;
}

function drawUpTo(state: GameState, p: PlayerState, rng: Rng) {
  while (p.hand.length < HAND_SIZE && drawOne(state, p, rng));
}

/** The actor wins ties: an action can complete someone else's ship too. */
function checkWinner(state: GameState, actorId: string): boolean {
  const order = [...state.players].sort((a, b) => (a.id === actorId ? -1 : b.id === actorId ? 1 : 0));
  const winner = order.find((p) => hasWon(p.body));
  if (!winner) return false;
  state.winner = winner.id;
  pushLog(state, { t: 'win', p: winner.id });
  return true;
}

/**
 * Moves to the next player. A player whose hand was wiped (EMP) loses the play:
 * their turn starts directly in the draw phase.
 */
function advanceTurn(state: GameState) {
  state.phase = 'play';
  for (let guard = 0; guard < state.players.length; guard++) {
    state.turn = (state.turn + 1) % state.players.length;
    const next = state.players[state.turn];
    if (next.hand.length > 0) return;
    pushLog(state, { t: 'skipped', p: next.id });
    if (canDraw(state)) {
      state.phase = 'draw';
      return;
    }
  }
}
