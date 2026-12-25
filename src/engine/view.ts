import type { Card, GameState, LogEntry, Slot } from './types';

export interface PublicPlayer {
  id: string;
  body: Slot[];
  handCount: number;
}

/** What one player may see of the game: everything except other hands and the deck order. */
export interface GameView {
  you: string;
  players: PublicPlayer[];
  hand: Card[];
  deckCount: number;
  discardCount: number;
  discardTop: Card | null;
  turnPlayerId: string;
  phase: 'play' | 'draw';
  winner: string | null;
  log: LogEntry[];
}

export function viewFor(state: GameState, playerId: string): GameView {
  return {
    you: playerId,
    players: state.players.map((p) => ({ id: p.id, body: p.body, handCount: p.hand.length })),
    hand: state.players.find((p) => p.id === playerId)?.hand ?? [],
    deckCount: state.deck.length,
    discardCount: state.discard.length,
    discardTop: state.discard.at(-1) ?? null,
    turnPlayerId: state.players[state.turn].id,
    phase: state.phase,
    winner: state.winner,
    log: state.log,
  };
}
