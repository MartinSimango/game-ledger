import { describe, expect, it } from 'vitest';
import { moveRobber, placeBuilding, setHexNumber, setHexTerrain } from '../src/engine/actions';
import { playerOutlooks, rollCounts, rollProbability, yieldsByRoll } from '../src/engine/stats';
import type { GameState, RollEntry } from '../src/types';
import { game, vertexOf } from './helpers';

const entry = (roll: number): RollEntry => ({ roll, paid: [] });

describe('roll counts', () => {
  it('counts each number and finds the most rolled, with ties', () => {
    const r = rollCounts([6, 8, 6, 8, 5, 7].map(entry));
    expect(r.total).toBe(6);
    expect(r.counts[6]).toBe(2);
    expect(r.counts[2]).toBe(0);
    expect(r.mostRolled).toEqual([6, 8]);
    expect(rollCounts([]).mostRolled).toEqual([]);
  });

  it('dice probabilities sum to 1', () => {
    const sum = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].reduce((s, n) => s + rollProbability(n), 0);
    expect(sum).toBeCloseTo(1);
    expect(rollProbability(7)).toBeCloseTo(6 / 36);
  });
});

describe('yields and outlook', () => {
  // Hexes 0, 3, 4 meet at one corner: wood 8, wheat 8, ore 5.
  function board(): GameState {
    let s = game('base', 2);
    s = setHexNumber(setHexTerrain(s, 0, 'wood'), 0, 8);
    s = setHexNumber(setHexTerrain(s, 3, 'wheat'), 3, 8);
    s = setHexNumber(setHexTerrain(s, 4, 'ore'), 4, 5);
    return placeBuilding(s, vertexOf('base', [0, 3, 4]), 0);
  }

  it('lists what each producing number pays each player', () => {
    const y = yieldsByRoll(board());
    expect(y.map((r) => r.roll)).not.toContain(7);
    expect(y.find((r) => r.roll === 8)!.totals).toEqual([2, 0]);
    expect(y.find((r) => r.roll === 5)!.paid[0].ore).toBe(1);
  });

  it('best roll and expected cards per roll', () => {
    const [p0, p1] = playerOutlooks(board());
    expect(p0.bestRolls).toEqual([8]);
    expect(p0.bestCards).toBe(2);
    // 8 pays 2 (5/36), 5 pays 1 (4/36) → 14/36
    expect(p0.expectedPerRoll).toBeCloseTo(14 / 36);
    expect(p0.expectedByResource.ore).toBeCloseTo(4 / 36);
    expect(p1.bestRolls).toEqual([]);
    expect(p1.expectedPerRoll).toBe(0);
  });

  it('takes the robber into account', () => {
    const s = moveRobber(board(), 0);
    expect(yieldsByRoll(s).find((r) => r.roll === 8)!.totals[0]).toBe(1);
  });
});
