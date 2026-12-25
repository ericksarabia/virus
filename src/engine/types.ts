export const COLORS = ['red', 'blue', 'green', 'yellow'] as const;
export type BaseColor = (typeof COLORS)[number];
/** `wild` matches every color. */
export type Color = BaseColor | 'wild';

export type SpecialKind = 'swap' | 'steal' | 'contagion' | 'emp' | 'mutiny';

export interface ModuleCard {
  id: string;
  kind: 'module';
  color: Color;
}
export interface FaultCard {
  id: string;
  kind: 'fault';
  color: Color;
}
export interface RepairCard {
  id: string;
  kind: 'repair';
  color: Color;
}
export interface SpecialCard {
  id: string;
  kind: SpecialKind;
}
export type Card = ModuleCard | FaultCard | RepairCard | SpecialCard;

/** A module installed in a player's ship, with the faults/repairs stacked on it. */
export interface Slot {
  module: ModuleCard;
  attachments: (FaultCard | RepairCard)[];
}

export type SlotStatus = 'healthy' | 'infected' | 'protected' | 'immune';

export interface PlayerState {
  id: string;
  hand: Card[];
  body: Slot[];
}

export interface SlotRef {
  playerId: string;
  slotId: string;
}

export interface ContagionMove {
  fromSlotId: string;
  to: SlotRef;
}

export type Action =
  | { type: 'install'; cardId: string }
  | { type: 'fault'; cardId: string; target: SlotRef }
  | { type: 'repair'; cardId: string; slotId: string }
  | { type: 'swap'; cardId: string; a: SlotRef; b: SlotRef }
  | { type: 'steal'; cardId: string; target: SlotRef }
  | { type: 'contagion'; cardId: string; moves: ContagionMove[] }
  | { type: 'emp'; cardId: string }
  | { type: 'mutiny'; cardId: string; targetPlayerId: string }
  | { type: 'discard'; cardIds: string[] }
  /** Take one card from the deck (only in the draw phase). */
  | { type: 'draw' };

export type LogEvent =
  | { t: 'install'; p: string; card: ModuleCard }
  | { t: 'fault'; p: string; target: string; module: ModuleCard; card: FaultCard; result: 'infected' | 'destroyed' | 'neutralized' }
  | { t: 'repair'; p: string; module: ModuleCard; card: RepairCard; result: 'repaired' | 'protected' | 'immunized' }
  | { t: 'swap'; p: string; a: { player: string; module: ModuleCard }; b: { player: string; module: ModuleCard } }
  | { t: 'steal'; p: string; from: string; module: ModuleCard }
  | { t: 'contagion'; p: string; moves: { to: string; module: ModuleCard }[] }
  | { t: 'emp'; p: string }
  | { t: 'mutiny'; p: string; target: string }
  | { t: 'discard'; p: string; count: number }
  | { t: 'skipped'; p: string }
  | { t: 'win'; p: string };

export interface LogEntry {
  seq: number;
  event: LogEvent;
}

export interface GameState {
  players: PlayerState[];
  deck: Card[];
  discard: Card[];
  /** Index into `players` of whoever plays now. */
  turn: number;
  /**
   * `play`: the current player must play or discard.
   * `draw`: they take cards from the deck, one per action, until they hold 3; then the turn passes.
   */
  phase: 'play' | 'draw';
  winner: string | null;
  log: LogEntry[];
  seq: number;
}

/** Random number in [0, 1). Injected so games are reproducible in tests. */
export type Rng = () => number;
