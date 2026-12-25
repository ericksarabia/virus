import type { Action, Card, Color, FaultCard, ModuleCard, RepairCard, Slot, SlotRef, SlotStatus } from './types';

export const HAND_SIZE = 3;
export const MAX_DISCARD = 3;
export const MODULES_TO_WIN = 4;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

export function colorsMatch(a: Color, b: Color): boolean {
  return a === 'wild' || b === 'wild' || a === b;
}

export function faultsOf(slot: Slot): FaultCard[] {
  return slot.attachments.filter((c): c is FaultCard => c.kind === 'fault');
}

export function repairsOf(slot: Slot): RepairCard[] {
  return slot.attachments.filter((c): c is RepairCard => c.kind === 'repair');
}

export function slotStatus(slot: Slot): SlotStatus {
  if (faultsOf(slot).length > 0) return 'infected';
  const repairs = repairsOf(slot).length;
  if (repairs >= 2) return 'immune';
  if (repairs === 1) return 'protected';
  return 'healthy';
}

/** Anything not infected counts toward victory; colors in a body are always distinct. */
export function hasWon(body: readonly Slot[]): boolean {
  return body.filter((s) => slotStatus(s) !== 'infected').length >= MODULES_TO_WIN;
}

export function hasColor(body: readonly Slot[], color: Color, ignoreSlotId?: string): boolean {
  return body.some((s) => s.module.id !== ignoreSlotId && s.module.color === color);
}

/**
 * The minimum a rule check needs. Both the server state and a client's
 * filtered view satisfy it, so the client can highlight legal moves.
 */
export interface RulesContext {
  players: readonly { id: string; body: readonly Slot[] }[];
  /** The acting player's hand. */
  hand: readonly Card[];
}

function findSlot(ctx: RulesContext, ref: SlotRef): Slot | undefined {
  return ctx.players.find((p) => p.id === ref.playerId)?.body.find((s) => s.module.id === ref.slotId);
}

function bodyOf(ctx: RulesContext, playerId: string): readonly Slot[] | undefined {
  return ctx.players.find((p) => p.id === playerId)?.body;
}

/** Returns a user-facing error message (Spanish UI), or null when the action is legal. */
export function validateAction(ctx: RulesContext, actorId: string, action: Action): string | null {
  const own = bodyOf(ctx, actorId);
  if (!own) return 'No estás en esta partida.';

  if (action.type === 'draw') return null; // phase is checked by applyAction

  if (action.type === 'discard') {
    const ids = action.cardIds;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_DISCARD) return `Descarta de 1 a ${MAX_DISCARD} cartas.`;
    if (new Set(ids).size !== ids.length) return 'Carta repetida.';
    if (!ids.every((id) => ctx.hand.some((c) => c.id === id))) return 'Esa carta no está en tu mano.';
    return null;
  }

  const card = ctx.hand.find((c) => c.id === action.cardId);
  if (!card) return 'Esa carta no está en tu mano.';
  if ((card.kind === 'module' ? 'install' : card.kind) !== action.type) return 'Esa carta no se juega así.';

  switch (action.type) {
    case 'install': {
      const m = card as ModuleCard;
      if (hasColor(own, m.color)) return 'Ya tienes un componente de ese tipo.';
      return null;
    }
    case 'fault': {
      if (action.target.playerId === actorId) return 'No puedes infectar tu propia computadora.';
      const slot = findSlot(ctx, action.target);
      if (!slot) return 'Ese componente no existe.';
      if (slotStatus(slot) === 'immune') return 'Ese componente está encriptado.';
      if (!colorsMatch((card as FaultCard).color, slot.module.color)) return 'El color no coincide.';
      return null;
    }
    case 'repair': {
      const slot = own.find((s) => s.module.id === action.slotId);
      if (!slot) return 'Solo puedes proteger componentes de tu computadora.';
      if (slotStatus(slot) === 'immune') return 'Ese componente ya está encriptado.';
      if (!colorsMatch((card as RepairCard).color, slot.module.color)) return 'El color no coincide.';
      return null;
    }
    case 'swap': {
      const { a, b } = action;
      if (a.playerId === b.playerId) return 'Elige componentes de dos jugadores distintos.';
      const sa = findSlot(ctx, a);
      const sb = findSlot(ctx, b);
      if (!sa || !sb) return 'Ese componente no existe.';
      if (slotStatus(sa) === 'immune' || slotStatus(sb) === 'immune') return 'Los componentes encriptados no se pueden mover.';
      if (hasColor(bodyOf(ctx, a.playerId)!, sb.module.color, sa.module.id)) return 'Un jugador quedaría con dos componentes iguales.';
      if (hasColor(bodyOf(ctx, b.playerId)!, sa.module.color, sb.module.id)) return 'Un jugador quedaría con dos componentes iguales.';
      return null;
    }
    case 'steal': {
      if (action.target.playerId === actorId) return 'Elige el componente de otro jugador.';
      const slot = findSlot(ctx, action.target);
      if (!slot) return 'Ese componente no existe.';
      if (slotStatus(slot) === 'immune') return 'Los componentes encriptados no se pueden robar.';
      if (hasColor(own, slot.module.color)) return 'Ya tienes un componente de ese tipo.';
      return null;
    }
    case 'contagion': {
      const moves = action.moves;
      if (!Array.isArray(moves) || moves.length === 0) return 'Elige al menos un virus para propagar.';
      const from = new Set<string>();
      const to = new Set<string>();
      for (const m of moves) {
        const src = own.find((s) => s.module.id === m.fromSlotId);
        if (!src || slotStatus(src) !== 'infected' || repairsOf(src).length > 0) return 'Solo propagas virus de componentes infectados de tu computadora.';
        if (m.to.playerId === actorId) return 'Los virus se propagan a otras computadoras.';
        const dst = findSlot(ctx, m.to);
        if (!dst) return 'Ese componente no existe.';
        if (dst.attachments.length > 0) return 'Solo puedes propagar a componentes sin virus ni antivirus.';
        if (!colorsMatch(faultsOf(src)[0].color, dst.module.color)) return 'El color no coincide.';
        const key = `${m.to.playerId}:${m.to.slotId}`;
        if (from.has(m.fromSlotId) || to.has(key)) return 'Cada componente solo se usa una vez.';
        from.add(m.fromSlotId);
        to.add(key);
      }
      return null;
    }
    case 'emp':
      return null;
    case 'mutiny': {
      if (action.targetPlayerId === actorId || !bodyOf(ctx, action.targetPlayerId)) return 'Elige a otro jugador.';
      return null;
    }
  }
}
