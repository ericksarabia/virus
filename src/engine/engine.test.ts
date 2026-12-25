import { describe, expect, it } from 'vitest';
import {
  applyAction,
  buildDeck,
  createGame,
  legalPlays,
  slotStatus,
  validateAction,
  viewFor,
  type Action,
  type Card,
  type Color,
  type GameState,
  type Rng,
  type Slot,
} from './index';

function seeded(seed: number): Rng {
  // mulberry32
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let uid = 0;
const mod = (color: Color) => ({ id: `m${++uid}`, kind: 'module' as const, color });
const fault = (color: Color) => ({ id: `f${++uid}`, kind: 'fault' as const, color });
const repair = (color: Color) => ({ id: `r${++uid}`, kind: 'repair' as const, color });
const special = (kind: 'swap' | 'steal' | 'contagion' | 'emp' | 'mutiny') => ({ id: `s${++uid}`, kind });
const slot = (m: ReturnType<typeof mod>, ...attachments: Slot['attachments']): Slot => ({ module: m, attachments });

/** Two-player state where `a` is on turn; filler cards keep the deck from running dry. */
function table(aHand: Card[], aBody: Slot[] = [], bBody: Slot[] = [], bHand: Card[] = [special('emp')]): GameState {
  const filler = Array.from({ length: 20 }, () => repair('wild'));
  return {
    players: [
      { id: 'a', hand: aHand, body: aBody },
      { id: 'b', hand: bHand, body: bBody },
    ],
    deck: filler,
    discard: [],
    turn: 0,
    phase: 'play',
    winner: null,
    log: [],
    seq: 0,
  };
}

const rng = seeded(1);
function step(state: GameState, action: Action, actor: string) {
  const res = applyAction(state, actor, action, rng);
  if (!res.ok) throw new Error(res.error);
  return res.state;
}
/** Plays an action, then takes cards from the deck until the turn passes. */
function play(state: GameState, action: Action, actor = 'a') {
  let s = step(state, action, actor);
  while (!s.winner && s.phase === 'draw' && s.players[s.turn].id === actor) s = step(s, { type: 'draw' }, actor);
  return s;
}
function reject(state: GameState, action: Action, actor = 'a') {
  const res = applyAction(state, actor, action, rng);
  expect(res.ok).toBe(false);
  return res.ok ? '' : res.error;
}

describe('deck', () => {
  it('has 68 unique cards', () => {
    const deck = buildDeck();
    expect(deck).toHaveLength(68);
    expect(new Set(deck.map((c) => c.id)).size).toBe(68);
  });
});

describe('modules', () => {
  it('installs a module and refills the hand', () => {
    const m = mod('red');
    const s = play(table([m]), { type: 'install', cardId: m.id });
    expect(s.players[0].body.map((x) => x.module.id)).toEqual([m.id]);
    expect(s.players[0].hand).toHaveLength(3);
    expect(s.turn).toBe(1);
  });

  it('rejects a duplicate color, but the wild module is its own type', () => {
    const red2 = mod('red');
    const wild = mod('wild');
    const s = table([red2, wild], [slot(mod('red'))]);
    reject(s, { type: 'install', cardId: red2.id });
    play(s, { type: 'install', cardId: wild.id });
  });

  it('rejects playing out of turn', () => {
    const m = mod('red');
    expect(reject(table([], [], [], [m]), { type: 'install', cardId: m.id }, 'b')).toMatch(/turno/);
  });
});

describe('faults and repairs', () => {
  it('infects, then destroys with a second fault', () => {
    const target = mod('blue');
    const f1 = fault('blue');
    let s = play(table([f1], [], [slot(target)]), { type: 'fault', cardId: f1.id, target: { playerId: 'b', slotId: target.id } });
    expect(slotStatus(s.players[1].body[0])).toBe('infected');

    const f2 = fault('wild');
    s.players[0].hand.push(f2);
    s.turn = 0;
    s = play(s, { type: 'fault', cardId: f2.id, target: { playerId: 'b', slotId: target.id } });
    expect(s.players[1].body).toHaveLength(0);
    expect(s.discard.map((c) => c.id)).toEqual(expect.arrayContaining([target.id, f1.id, f2.id]));
  });

  it('a fault cancels a single repair', () => {
    const m = mod('green');
    const f = fault('green');
    const s = play(table([f], [], [slot(m, repair('green'))]), { type: 'fault', cardId: f.id, target: { playerId: 'b', slotId: m.id } });
    expect(slotStatus(s.players[1].body[0])).toBe('healthy');
  });

  it('two repairs make a module immune to faults and specials', () => {
    const m = mod('yellow');
    const r = repair('yellow');
    let s = play(table([r], [slot(m, repair('wild'))]), { type: 'repair', cardId: r.id, slotId: m.id });
    expect(slotStatus(s.players[0].body[0])).toBe('immune');
    const f = fault('yellow');
    const st = special('steal');
    s.players[1].hand = [f, st];
    expect(reject(s, { type: 'fault', cardId: f.id, target: { playerId: 'a', slotId: m.id } }, 'b')).toMatch(/encriptado/);
    expect(reject(s, { type: 'steal', cardId: st.id, target: { playerId: 'a', slotId: m.id } }, 'b')).toMatch(/encriptados/);
  });

  it('rejects mismatched colors and faults on your own ship', () => {
    const m = mod('red');
    const f = fault('blue');
    const own = fault('red');
    reject(table([f], [], [slot(m)]), { type: 'fault', cardId: f.id, target: { playerId: 'b', slotId: m.id } });
    reject(table([own], [slot(m)]), { type: 'fault', cardId: own.id, target: { playerId: 'a', slotId: m.id } });
  });

  it('a repair cures an infected module', () => {
    const m = mod('red');
    const r = repair('wild');
    const s = play(table([r], [slot(m, fault('red'))]), { type: 'repair', cardId: r.id, slotId: m.id });
    expect(slotStatus(s.players[0].body[0])).toBe('healthy');
  });
});

describe('specials', () => {
  it('swap exchanges modules with their attachments', () => {
    const ma = mod('red');
    const mb = mod('blue');
    const sw = special('swap');
    const s = play(table([sw], [slot(ma)], [slot(mb, fault('blue'))]), {
      type: 'swap',
      cardId: sw.id,
      a: { playerId: 'a', slotId: ma.id },
      b: { playerId: 'b', slotId: mb.id },
    });
    expect(s.players[0].body[0].module.id).toBe(mb.id);
    expect(s.players[0].body[0].attachments).toHaveLength(1);
    expect(s.players[1].body[0].module.id).toBe(ma.id);
  });

  it('swap refuses to leave a player with duplicate colors, but same color is fine', () => {
    const sw = special('swap');
    const aRed = mod('red');
    const aBlue = mod('blue');
    const bBlue = mod('blue');
    const bRed = mod('red');
    const s = table([sw], [slot(aRed), slot(aBlue)], [slot(bBlue), slot(bRed)]);
    reject(s, { type: 'swap', cardId: sw.id, a: { playerId: 'a', slotId: aRed.id }, b: { playerId: 'b', slotId: bBlue.id } });
    play(s, { type: 'swap', cardId: sw.id, a: { playerId: 'a', slotId: aRed.id }, b: { playerId: 'b', slotId: bRed.id } });
  });

  it('steal takes a module whose color you lack', () => {
    const st = special('steal');
    const m = mod('green');
    const s = play(table([st], [], [slot(m)]), { type: 'steal', cardId: st.id, target: { playerId: 'b', slotId: m.id } });
    expect(s.players[0].body[0].module.id).toBe(m.id);
    expect(s.players[1].body).toHaveLength(0);
  });

  it('contagion moves faults onto clean matching modules only', () => {
    const c = special('contagion');
    const mine = mod('red');
    const clean = mod('red');
    const guarded = mod('wild');
    const s0 = table([c], [slot(mine, fault('red'))], [slot(clean), slot(guarded, repair('red'))]);
    reject(s0, { type: 'contagion', cardId: c.id, moves: [{ fromSlotId: mine.id, to: { playerId: 'b', slotId: guarded.id } }] });
    const s = play(s0, { type: 'contagion', cardId: c.id, moves: [{ fromSlotId: mine.id, to: { playerId: 'b', slotId: clean.id } }] });
    expect(slotStatus(s.players[0].body[0])).toBe('healthy');
    expect(slotStatus(s.players[1].body[0])).toBe('infected');
  });

  it('emp wipes other hands and those players lose their next play', () => {
    const e = special('emp');
    let s = play(table([e]), { type: 'emp', cardId: e.id });
    expect(s.players[1].hand).toHaveLength(0);
    expect(s.turn).toBe(1);
    expect(s.phase).toBe('draw'); // b can only refill
    expect(s.log.map((l) => l.event.t)).toEqual(['emp', 'skipped']);
    s = play(s, { type: 'draw' }, 'b');
    expect(s.players[1].hand).toHaveLength(3);
    expect(s.turn).toBe(0);
    expect(s.phase).toBe('play');
  });

  it('mutiny swaps whole ships, immune modules included', () => {
    const mu = special('mutiny');
    const mine = mod('red');
    const theirs = mod('blue');
    const s = play(table([mu], [slot(mine)], [slot(theirs, repair('blue'), repair('blue'))]), {
      type: 'mutiny',
      cardId: mu.id,
      targetPlayerId: 'b',
    });
    expect(s.players[0].body[0].module.id).toBe(theirs.id);
    expect(s.players[1].body[0].module.id).toBe(mine.id);
  });
});

describe('turns and victory', () => {
  it('after playing you take cards one at a time, then the turn passes', () => {
    const m = mod('red');
    let s = step(table([m, repair('red'), repair('blue')]), { type: 'install', cardId: m.id }, 'a');
    expect(s.phase).toBe('draw');
    expect(s.turn).toBe(0);
    expect(reject(s, { type: 'discard', cardIds: [s.players[0].hand[0].id] })).toMatch(/mazo/);
    s = step(s, { type: 'draw' }, 'a');
    expect(s.players[0].hand).toHaveLength(3);
    expect(s.turn).toBe(1);
    expect(s.phase).toBe('play');
    expect(reject(s, { type: 'draw' }, 'b')).toMatch(/juega/);
  });

  it('discarding 1-3 cards ends the turn', () => {
    const cards = [mod('red'), mod('blue'), mod('green')];
    const s = play(table(cards), { type: 'discard', cardIds: cards.map((c) => c.id) });
    expect(s.discard).toHaveLength(3);
    expect(s.players[0].hand.some((c) => cards.some((x) => x.id === c.id))).toBe(false);
    reject(table(cards), { type: 'discard', cardIds: [] });
  });

  it('reshuffles the discard pile when the deck runs out', () => {
    const m = mod('red');
    const s0 = table([m]);
    s0.deck = [];
    s0.discard = [repair('red'), repair('blue'), repair('green'), repair('yellow')];
    const s = play(s0, { type: 'install', cardId: m.id });
    expect(s.players[0].hand).toHaveLength(3);
    expect(s.deck.length + s.discard.length).toBe(1);
  });

  it('four non-infected modules win; infected ones do not count', () => {
    const last = mod('yellow');
    const body = [slot(mod('red')), slot(mod('blue'), repair('blue')), slot(mod('green'))];
    const s = play(table([last], body), { type: 'install', cardId: last.id });
    expect(s.winner).toBe('a');
    expect(applyAction(s, 'b', { type: 'discard', cardIds: [s.players[1].hand[0].id] }, rng).ok).toBe(false);

    const sick = [slot(mod('red'), fault('red')), slot(mod('blue')), slot(mod('green'))];
    const last2 = mod('yellow');
    expect(play(table([last2], sick), { type: 'install', cardId: last2.id }).winner).toBeNull();
  });

  it('the view hides other hands and the deck', () => {
    const g = createGame(['a', 'b', 'c'], seeded(3));
    const v = viewFor(g, 'b');
    expect(v.hand).toEqual(g.players[1].hand);
    expect(JSON.stringify(v)).not.toContain(JSON.stringify(g.players[0].hand[0]));
    expect(v).not.toHaveProperty('deck');
    expect(v.players.every((p) => p.handCount === 3)).toBe(true);
  });
});

describe('random games', () => {
  const ids = ['p1', 'p2', 'p3', 'p4'];

  function randomTurn(g: GameState, r: Rng): GameState {
    const actor = g.players[g.turn];
    if (g.phase === 'draw') {
      const res = applyAction(g, actor.id, { type: 'draw' }, r);
      if (!res.ok) throw new Error(res.error);
      return res.state;
    }
    const ctx = { players: g.players, hand: actor.hand };
    const plays = actor.hand.flatMap((c) => legalPlays(ctx, actor.id, c));
    // Favor building so games actually finish.
    const action: Action =
      plays.length > 0 && r() < 0.85
        ? plays[Math.floor(r() * plays.length)]
        : { type: 'discard', cardIds: actor.hand.slice(0, 1 + Math.floor(r() * actor.hand.length)).map((c) => c.id) };
    expect(validateAction(ctx, actor.id, action)).toBeNull();
    const res = applyAction(g, actor.id, action, r);
    if (!res.ok) throw new Error(`${res.error}: ${JSON.stringify(action)}`);
    return res.state;
  }

  it('keep every invariant over 2000 games', () => {
    let finished = 0;
    for (let seed = 1; seed <= 2000; seed++) {
      const r = seeded(seed);
      const n = 2 + (seed % 3);
      let g = createGame(ids.slice(0, n), r);
      for (let turn = 0; turn < 1200 && !g.winner; turn++) {
        g = randomTurn(g, r);
        const all = [...g.deck, ...g.discard, ...g.players.flatMap((p) => [...p.hand, ...p.body.flatMap((s) => [s.module, ...s.attachments])])];
        expect(all).toHaveLength(68);
        expect(new Set(all.map((c) => c.id)).size).toBe(68);
        for (const p of g.players) {
          expect(p.hand.length).toBeLessThanOrEqual(3);
          const colors = p.body.map((s) => s.module.color);
          expect(new Set(colors).size).toBe(colors.length);
          for (const s of p.body) {
            const f = s.attachments.filter((c) => c.kind === 'fault').length;
            const rep = s.attachments.filter((c) => c.kind === 'repair').length;
            expect(f <= 1 && rep <= 2 && !(f && rep)).toBe(true);
          }
        }
      }
      if (g.winner) finished++;
    }
    expect(finished).toBeGreaterThan(1900);
  }, 60_000);
});
