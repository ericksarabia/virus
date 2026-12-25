import { validateAction, type RulesContext } from './rules';
import type { Action, Card, SlotRef } from './types';

/**
 * Every legal play of one card (contagion: each single-fault move only).
 * Used to grey out unplayable cards in the UI and to drive random players in tests.
 */
export function legalPlays(ctx: RulesContext, actorId: string, card: Card): Action[] {
  const refs: SlotRef[] = ctx.players.flatMap((p) => p.body.map((s) => ({ playerId: p.id, slotId: s.module.id })));
  const own = refs.filter((r) => r.playerId === actorId);
  const others = refs.filter((r) => r.playerId !== actorId);
  const cardId = card.id;
  let candidates: Action[] = [];
  switch (card.kind) {
    case 'module':
      candidates = [{ type: 'install', cardId }];
      break;
    case 'fault':
      candidates = others.map((target) => ({ type: 'fault', cardId, target }));
      break;
    case 'repair':
      candidates = own.map((r) => ({ type: 'repair', cardId, slotId: r.slotId }));
      break;
    case 'steal':
      candidates = others.map((target) => ({ type: 'steal', cardId, target }));
      break;
    case 'swap':
      for (let i = 0; i < refs.length; i++)
        for (let j = i + 1; j < refs.length; j++) candidates.push({ type: 'swap', cardId, a: refs[i], b: refs[j] });
      break;
    case 'contagion':
      for (const from of own)
        for (const to of others) candidates.push({ type: 'contagion', cardId, moves: [{ fromSlotId: from.slotId, to }] });
      break;
    case 'emp':
      candidates = [{ type: 'emp', cardId }];
      break;
    case 'mutiny':
      candidates = ctx.players.filter((p) => p.id !== actorId).map((p) => ({ type: 'mutiny', cardId, targetPlayerId: p.id }));
      break;
  }
  return candidates.filter((a) => validateAction(ctx, actorId, a) === null);
}
