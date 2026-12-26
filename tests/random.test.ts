import { describe, expect, it } from 'vitest';
import { buildBoard } from '../src/board/geometry';
import { LAYOUTS } from '../src/board/layouts';
import { commit, type Session, undo } from '../src/engine/actions';
import { HARBOR_COUNTS } from '../src/engine/harbors';
import { redsTouch, shuffleHarbors, shuffleMap, shuffleNumbers, shuffleTerrain } from '../src/engine/random';
import type { GameState, LayoutId } from '../src/types';
import { game } from './helpers';

/** Small seeded generator (mulberry32) so failures can be replayed. */
function seeded(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const count = <T,>(xs: T[]) => xs.reduce<Record<string, number>>((m, x) => ({ ...m, [String(x)]: (m[String(x)] ?? 0) + 1 }), {});

function checkFullMap(s: GameState, layout: LayoutId) {
  expect(count(s.hexes.map((h) => h.terrain))).toEqual(count(Object.entries(LAYOUTS[layout].terrainCounts).flatMap(([t, n]) => Array(n).fill(t))));
  expect(count(s.hexes.filter((h) => h.number !== null).map((h) => h.number))).toEqual(
    count(Object.entries(LAYOUTS[layout].numberCounts).flatMap(([k, n]) => Array(n).fill(Number(k)))),
  );
  for (const h of s.hexes) expect(h.terrain === 'desert' ? h.number === null : h.number !== null).toBe(true);
  expect(s.hexes[s.robberHex!].terrain).toBe('desert');
}

describe('random map', () => {
  for (const layout of ['base', 'ext56'] as const) {
    it(`${layout}: uses the printed tiles and tokens, robber on a desert`, () => {
      for (let seed = 1; seed <= 20; seed++) checkFullMap(shuffleMap(game(layout), { separateRed: false }, seeded(seed)).state, layout);
    });

    it(`${layout}: keeps 6s and 8s apart when asked`, () => {
      for (let seed = 1; seed <= 40; seed++) {
        const r = shuffleMap(game(layout), { separateRed: true }, seeded(seed));
        expect(r.redsTouch).toBe(false);
        expect(redsTouch(r.state)).toBe(false);
      }
    });
  }

  it('without the rule, reds do sometimes touch (the option really matters)', () => {
    const touching = Array.from({ length: 60 }, (_, i) => redsTouch(shuffleMap(game(), { separateRed: false }, seeded(i + 1)).state));
    expect(touching.some(Boolean)).toBe(true);
  });

  it('numbers only leaves the terrain alone', () => {
    const s = shuffleTerrain(game(), seeded(3));
    const n = shuffleNumbers(s, { separateRed: true }, seeded(4)).state;
    expect(n.hexes.map((h) => h.terrain)).toEqual(s.hexes.map((h) => h.terrain));
    checkFullMap(n, 'base');
  });

  it('terrain only keeps every number token', () => {
    const full = shuffleMap(game(), { separateRed: false }, seeded(5)).state;
    for (let seed = 10; seed < 30; seed++) {
      const t = shuffleTerrain(full, seeded(seed));
      checkFullMap(t, 'base');
    }
  });

  it('numbers on an unset board fill all but the extra hex', () => {
    const n = shuffleNumbers(game(), { separateRed: false }, seeded(1)).state;
    expect(n.hexes.filter((h) => h.number !== null)).toHaveLength(18);
    expect(n.hexes.every((h) => h.terrain === null)).toBe(true);
  });

  it('is one undoable change', () => {
    let session: Session = { state: game(), history: [], future: [] };
    const before = session.state;
    session = commit(session, shuffleMap(session.state, { separateRed: true }, seeded(9)).state);
    expect(undo(session).state).toEqual(before);
  });
});

describe('random harbors', () => {
  for (const layout of ['base', 'ext56'] as const) {
    it(`${layout}: places the printed set on the coast, no two sharing a corner`, () => {
      const g = buildBoard(layout);
      for (let seed = 1; seed <= 10; seed++) {
        const s = shuffleHarbors(game(layout), seeded(seed));
        const keys = Object.keys(s.harbors!);
        expect(count(Object.values(s.harbors!))).toEqual(
          Object.fromEntries(Object.entries(HARBOR_COUNTS[layout]).filter(([, n]) => n > 0).map(([k, n]) => [k, n])),
        );
        const corners = keys.flatMap((k) => [g.edgeByKey.get(k)!.a, g.edgeByKey.get(k)!.b]);
        expect(new Set(corners).size).toBe(corners.length);
        for (const k of keys) expect(g.edgeByKey.get(k)!.hexIds).toHaveLength(1);
      }
    });
  }

  it('with harbors already placed, shuffles kinds on the same spots', () => {
    const placed = shuffleHarbors(game(), seeded(1));
    const again = shuffleHarbors(placed, seeded(2));
    expect(Object.keys(again.harbors!).sort()).toEqual(Object.keys(placed.harbors!).sort());
    expect(count(Object.values(again.harbors!))).toEqual(count(Object.values(placed.harbors!)));
  });
});
