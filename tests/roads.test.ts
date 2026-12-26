import { describe, expect, it } from 'vitest';
import { buildBoard, edgeKey } from '../src/board/geometry';
import { commit, placeBuilding, placeRoad, redo, removeRoad, type Session, setAward, setFeature, undo } from '../src/engine/actions';
import { roadLengths, suggestedLongestRoad } from '../src/engine/roads';
import type { GameState } from '../src/types';
import { game } from './helpers';

const g = buildBoard('base');
/** The centre hex's corners, in order around it. */
const ring = g.hexes[9].vertexKeys;
/** Edge i runs from corner i to corner i+1 around the centre hex. */
const ringEdge = (i: number) => edgeKey(ring[i % 6], ring[(i + 1) % 6]);
/** An edge leaving corner `i` of the centre hex, away from it. */
const spoke = (i: number) => {
  const out = g.vertexByKey.get(ring[i])!.neighbors.find((n) => !ring.includes(n))!;
  return edgeKey(ring[i], out);
};

function withRoads(edges: string[], player = 0, s: GameState = game()): GameState {
  return edges.reduce((st, e) => placeRoad(st, e, player), s);
}

describe('roads', () => {
  it('counts a straight trail', () => {
    const s = withRoads([0, 1, 2, 3].map(ringEdge));
    expect(roadLengths(s)).toEqual([4, 0, 0]);
  });

  it('a branch counts the longest path, not every road', () => {
    // Five around the hex plus a spoke off the middle: the longest trail is still 5.
    const s = withRoads([...[0, 1, 2, 3, 4].map(ringEdge), spoke(2)]);
    expect(roadLengths(s)[0]).toBe(5);
    // A spoke off the end extends it.
    expect(roadLengths(placeRoad(s, spoke(5), 0))[0]).toBe(6);
  });

  it('a loop counts each road once', () => {
    const s = withRoads([0, 1, 2, 3, 4, 5].map(ringEdge));
    expect(roadLengths(s)[0]).toBe(6);
  });

  it("an opponent's settlement breaks the trail; your own doesn't", () => {
    let s = withRoads([0, 1, 2, 3, 4].map(ringEdge));
    s = { ...s, allowDistanceBreak: true };
    expect(roadLengths(placeBuilding(s, ring[2], 0))[0]).toBe(5);
    // Corner 2 sits between roads 1 and 2: trails are 0–1 (2 long) and 2–4 (3 long).
    expect(roadLengths(placeBuilding(s, ring[2], 1))[0]).toBe(3);
  });

  it('suggests 5 or more, and the holder keeps a tie', () => {
    let s = withRoads([0, 1, 2, 3].map(ringEdge), 0);
    expect(suggestedLongestRoad(s)).toBeNull();
    s = placeRoad(s, ringEdge(4), 0);
    expect(suggestedLongestRoad(s)).toBe(0);

    // Player 1 builds an equal trail elsewhere (around hex 0).
    const ring0 = g.hexes[0].vertexKeys;
    s = [0, 1, 2, 3, 4].reduce((st, i) => placeRoad(st, edgeKey(ring0[i], ring0[i + 1]), 1), s);
    expect(roadLengths(s).slice(0, 2)).toEqual([5, 5]);
    expect(suggestedLongestRoad(s)).toBeNull(); // tie, nobody holds it
    expect(suggestedLongestRoad(setAward(s, 'longestRoad', 1))).toBe(1); // holder keeps it
  });

  it('placing on a road reassigns it; removing clears it; undo/redo work', () => {
    let session: Session = { state: game(), history: [], future: [] };
    session = commit(session, placeRoad(session.state, ringEdge(0), 0));
    session = commit(session, placeRoad(session.state, ringEdge(0), 2));
    expect(session.state.roads).toEqual({ [ringEdge(0)]: 2 });
    session = commit(session, removeRoad(session.state, ringEdge(0)));
    expect(session.state.roads).toEqual({});
    session = undo(session);
    expect(session.state.roads).toEqual({ [ringEdge(0)]: 2 });
    session = redo(session);
    expect(session.state.roads).toEqual({});
  });

  it('refuses unknown edges and players, and the same road twice', () => {
    const s = game();
    expect(placeRoad(s, 'nope|nada', 0)).toBe(s);
    expect(placeRoad(s, ringEdge(0), 9)).toBe(s);
    const once = placeRoad(s, ringEdge(0), 0);
    expect(placeRoad(once, ringEdge(0), 0)).toBe(once);
  });

  it('turning roads off keeps them, and on again brings them back', () => {
    let s = setFeature(withRoads([ringEdge(0)]), 'roads', true);
    s = setFeature(s, 'roads', false);
    expect(s.features?.roads).toBe(false);
    expect(s.roads).toEqual({ [ringEdge(0)]: 0 });
    expect(setFeature(s, 'roads', true).features?.roads).toBe(true);
    expect(setFeature(s, 'roads', false)).toBe(s);
  });
});
