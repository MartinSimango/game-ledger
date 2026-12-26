import { describe, expect, it } from 'vitest';
import { commit, placeBuilding, redo, type Session, setAward, undo } from '../src/engine/actions';
import { leaders, pointsFor } from '../src/engine/points';
import type { GameState } from '../src/types';
import { game, vertexOf } from './helpers';

describe('points', () => {
  it('settlements 1, cities 2, awards 2 each', () => {
    let s = game('base', 3);
    const a = vertexOf('base', [0, 3, 4]);
    const b = vertexOf('base', [8, 9, 13]);
    s = placeBuilding(s, a, 0);
    s = placeBuilding(placeBuilding(s, b, 1), b, 1); // city
    s = setAward(s, 'largestArmy', 0);
    s = setAward(s, 'longestRoad', 1);
    const p = pointsFor(s);
    expect(p[0]).toMatchObject({ settlements: 1, cities: 0, largestArmy: true, total: 3 });
    expect(p[1]).toMatchObject({ settlements: 0, cities: 1, longestRoad: true, total: 4 });
    expect(p[2].total).toBe(0);
    expect(leaders(p)).toEqual([1]);
  });

  it('an award moves between players and can be cleared', () => {
    let s = setAward(game(), 'longestRoad', 0);
    s = setAward(s, 'longestRoad', 2);
    expect(pointsFor(s).map((p) => p.longestRoad)).toEqual([false, false, true]);
    s = setAward(s, 'longestRoad', null);
    expect(s.awards).toEqual({ largestArmy: null, longestRoad: null });
    expect(setAward(s, 'longestRoad', null)).toBe(s);
  });

  it('nobody leads with zero points', () => {
    expect(leaders(pointsFor(game()))).toEqual([]);
  });
});

describe('undo and redo', () => {
  it('redo brings back what undo took away, and a new change clears redo', () => {
    const s0 = game();
    const s1 = setAward(s0, 'largestArmy', 1);
    const s2 = setAward(s1, 'longestRoad', 2);
    let session: Session = { state: s0, history: [] as GameState[] };
    session = commit(commit(session, s1), s2);
    session = undo(undo(session));
    expect(session.state).toEqual(s0);
    session = redo(session);
    expect(session.state).toEqual(s1);
    session = redo(session);
    expect(session.state).toEqual(s2);
    expect(redo(session)).toBe(session);

    session = undo(session);
    session = commit(session, setAward(session.state, 'largestArmy', 0));
    expect(session.future).toEqual([]);
    expect(redo(session)).toBe(session);
  });
});
