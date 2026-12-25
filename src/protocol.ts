import type { Action, GameView } from './engine';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;
export const ROOM_CODE_RE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);
export const MAX_NAME_LENGTH = 20;

export type ClientMessage =
  | { type: 'hello'; token: string; name: string }
  | { type: 'start' }
  | { type: 'action'; action: Action }
  | { type: 'rematch' }
  /** Host only: pass the turn of a disconnected player. */
  | { type: 'skip' };

export interface MemberView {
  id: string;
  name: string;
  connected: boolean;
}

export interface RoomView {
  code: string;
  you: string;
  hostId: string | null;
  members: MemberView[];
  phase: 'lobby' | 'playing' | 'finished';
  game: GameView | null;
}

export type ServerMessage = { type: 'room'; room: RoomView } | { type: 'error'; message: string };
