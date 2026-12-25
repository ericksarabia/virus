import { COLORS, type Card, type Rng, type SpecialKind } from './types';

/** Deck composition: 68 cards. */
export const DECK_SPEC = {
  modulesPerColor: 5,
  wildModules: 1,
  faultsPerColor: 4,
  wildFaults: 1,
  repairsPerColor: 4,
  wildRepairs: 4,
  specials: { swap: 3, steal: 3, contagion: 2, emp: 1, mutiny: 1 } satisfies Record<SpecialKind, number>,
};

export function buildDeck(): Card[] {
  const cards: Card[] = [];
  let n = 0;
  const id = () => `c${++n}`;
  const add = (kind: 'module' | 'fault' | 'repair', perColor: number, wild: number) => {
    for (const color of COLORS) for (let i = 0; i < perColor; i++) cards.push({ id: id(), kind, color });
    for (let i = 0; i < wild; i++) cards.push({ id: id(), kind, color: 'wild' });
  };
  add('module', DECK_SPEC.modulesPerColor, DECK_SPEC.wildModules);
  add('fault', DECK_SPEC.faultsPerColor, DECK_SPEC.wildFaults);
  add('repair', DECK_SPEC.repairsPerColor, DECK_SPEC.wildRepairs);
  for (const [kind, count] of Object.entries(DECK_SPEC.specials) as [SpecialKind, number][]) {
    for (let i = 0; i < count; i++) cards.push({ id: id(), kind });
  }
  return cards;
}

/** Fisher-Yates shuffle, returns a new array. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
