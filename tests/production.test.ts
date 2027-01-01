import { describe, expect, it } from 'vitest';
import {
  applyRoll,
  commit,
  moveRobber,
  placeBuilding,
  removeBuilding,
  setAllowDistanceBreak,
  setHexNumber,
  setHexTerrain,
  undo,
  violatesDistance,
} from '../src/engine/actions';
import { buildBoard } from '../src/board/geometry';
import { computeProduction, litVertices } from '../src/engine/production';
import type { GameState, Terrain } from '../src/types';
import { game, vertexOf } from './helpers';

function withHex(s: GameState, id: number, terrain: Terrain, n: number | null): GameState {
  return setHexNumber(setHexTerrain(s, id, terrain), id, n);
}

// Hexes 0, 3, 4 meet at one vertex on the standard board.
function setupBoard(): GameState {
  let s = game('base', 3);
  s = withHex(s, 0, 'wood', 8);
  s = withHex(s, 3, 'wheat', 8);
  s = withHex(s, 4, 'ore', 5);
  s = withHex(s, 9, 'desert', null);
  return s;
}

describe('production', () => {
  it('settlement gets 1 per matching hex, city gets 2', () => {
    let s = setupBoard();
    const v = vertexOf('base', [0, 3, 4]);
    s = placeBuilding(s, v, 0);
    let r = computeProduction(s, 8);
    expect(r.paid[0]).toMatchObject({ wood: 1, wheat: 1, ore: 0 });

    s = placeBuilding(s, v, 1); // upgrade keeps original owner
    expect(s.buildings[v]).toEqual({ player: 0, type: 'city' });
    r = computeProduction(s, 8);
    expect(r.paid[0]).toMatchObject({ wood: 2, wheat: 2 });
    expect(computeProduction(s, 5).paid[0].ore).toBe(2);
  });

  it('robber hex produces nothing and is reported as blocked', () => {
    let s = setupBoard();
    s = placeBuilding(s, vertexOf('base', [0, 3, 4]), 0);
    s = moveRobber(s, 3);
    const r = computeProduction(s, 8);
    expect(r.paid[0]).toMatchObject({ wood: 1, wheat: 0 });
    expect(r.blocked[0].wheat).toBe(1);
  });

  it('lights the buildings that collect on a roll, not robbed ones or a 7', () => {
    const v = vertexOf('base', [0, 3, 4]);
    const s = placeBuilding(setupBoard(), v, 0);
    expect([...litVertices(s, 8)]).toEqual([v]);
    expect(litVertices(moveRobber(moveRobber(s, 0), 3), 8)).toEqual(new Set([v])); // hex 0 still pays
    expect(litVertices(moveRobber(s, 4), 5).size).toBe(0);
    expect(litVertices(s, 7).size).toBe(0);
    expect(litVertices(s, null).size).toBe(0);
  });

  it('a third tap takes the city off', () => {
    const v = vertexOf('base', [0, 3, 4]);
    const city = placeBuilding(placeBuilding(setupBoard(), v, 0), v, 0);
    expect(placeBuilding(city, v, 1).buildings[v]).toBeUndefined();
  });

  it('a 7 pays nothing', () => {
    let s = setupBoard();
    s = placeBuilding(s, vertexOf('base', [0, 3, 4]), 0);
    const { state, result } = applyRoll(s, 7);
    expect(result.paid[0]).toMatchObject({ wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 });
    expect(state.rollLog[0].roll).toBe(7);
  });

  it('desert starts with the robber', () => {
    expect(setupBoard().robberHex).toBe(9);
  });

  it('applyRoll logs each player\'s payout without tracking hands', () => {
    let s = setupBoard();
    s = placeBuilding(s, vertexOf('base', [0, 3, 4]), 0);
    s = placeBuilding(s, vertexOf('base', [0]), 1); // top corner of hex 0
    const { state, result } = applyRoll(s, 8);
    expect(result.paid[0]).toMatchObject({ wood: 1, wheat: 1 });
    expect(result.paid[1].wood).toBe(1);
    expect(state.rollLog[0]).toMatchObject({ roll: 8, paid: result.paid, blocked: result.blocked });
    expect(state.rollLog[0].at).toBeTypeOf('number');
    expect(state.players[0]).toEqual(s.players[0]); // players only hold a name and colour
  });

  it('the bank is unlimited: big payouts are never capped', () => {
    let s = setupBoard();
    s = setHexNumber(setHexTerrain(s, 12, 'wood'), 12, 8);
    s = setAllowDistanceBreak(s, true);
    const g = buildBoard('base');
    // Cities on every corner of both wood-8 hexes (0 and 12): 12 cities × 2 = 24 wood.
    for (const hexId of [0, 12]) {
      for (const key of g.hexes[hexId].vertexKeys) s = placeBuilding(placeBuilding(s, key, 0), key, 0);
    }
    expect(computeProduction(s, 8).paid[0].wood).toBe(24);
  });

  it('remove downgrades city to settlement, then removes', () => {
    let s = setupBoard();
    const v = vertexOf('base', [0, 3, 4]);
    s = placeBuilding(placeBuilding(s, v, 2), v, 2);
    s = removeBuilding(s, v);
    expect(s.buildings[v]).toEqual({ player: 2, type: 'settlement' });
    s = removeBuilding(s, v);
    expect(s.buildings[v]).toBeUndefined();
  });
});

describe('undo', () => {
  it('undo restores the previous state', () => {
    const s0 = setupBoard();
    let session = { state: s0, history: [] as GameState[] };
    session = commit(session, placeBuilding(s0, vertexOf('base', [0, 3, 4]), 0));
    session = commit(session, applyRoll(session.state, 8).state);
    expect(session.state.rollLog).toHaveLength(1);
    session = undo(session);
    expect(session.state.rollLog).toHaveLength(0);
    session = undo(session);
    expect(session.state).toEqual(s0);
    expect(undo(session)).toBe(session);
  });
});

describe('distance rule', () => {
  it('refuses a settlement next to another building unless the override is on', () => {
    let s = game();
    const a = vertexOf('base', [0, 3, 4]);
    s = placeBuilding(s, a, 0);
    const neighbour: string = buildBoard('base').vertexByKey.get(a)!.neighbors[0];
    expect(violatesDistance(s, neighbour)).toBe(true);
    expect(placeBuilding(s, neighbour, 1)).toBe(s);

    s = setAllowDistanceBreak(s, true);
    s = placeBuilding(s, neighbour, 1);
    expect(s.buildings[neighbour]).toEqual({ player: 1, type: 'settlement' });
  });

  it('two hexes apart is fine', () => {
    let s = game();
    s = placeBuilding(s, vertexOf('base', [0, 3, 4]), 0);
    expect(violatesDistance(s, vertexOf('base', [4, 8, 9]))).toBe(false);
  });

  it('every vertex has 2–3 neighbours', () => {
    for (const v of buildBoard('ext56').vertices) {
      expect(v.neighbors.length).toBeGreaterThanOrEqual(2);
      expect(v.neighbors.length).toBeLessThanOrEqual(3);
    }
  });
});
