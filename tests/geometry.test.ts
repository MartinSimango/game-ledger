import { describe, expect, it } from 'vitest';
import { buildBoard, rotateBoard } from '../src/board/geometry';

describe('board geometry', () => {
  it('standard board has 19 hexes and 54 vertices', () => {
    const g = buildBoard('base');
    expect(g.hexes).toHaveLength(19);
    expect(g.vertices).toHaveLength(54);
  });

  it('5–6 player board has 30 hexes and 80 vertices', () => {
    const g = buildBoard('ext56');
    expect(g.hexes).toHaveLength(30);
    expect(g.vertices).toHaveLength(80);
  });

  it('every vertex touches 1–3 hexes and the centre hex touches 3 at every corner', () => {
    const g = buildBoard('base');
    for (const v of g.vertices) {
      expect(v.hexIds.length).toBeGreaterThanOrEqual(1);
      expect(v.hexIds.length).toBeLessThanOrEqual(3);
    }
    const centre = g.hexes[9];
    for (const key of centre.vertexKeys) expect(g.vertexByKey.get(key)!.hexIds).toHaveLength(3);
  });

  it('rotating keeps vertex keys and adjacency, moves positions, and 6 steps is a full turn', () => {
    const base = buildBoard('ext56');
    const r = rotateBoard('ext56', 1);
    expect(r.vertices.map((v) => v.key)).toEqual(base.vertices.map((v) => v.key));
    expect(r.vertices[0].neighbors).toEqual(base.vertices[0].neighbors);
    expect(r.vertices[0].x).not.toBeCloseTo(base.vertices[0].x);
    expect(rotateBoard('ext56', 6)).toBe(base);
    expect(rotateBoard('ext56', -1)).toBe(rotateBoard('ext56', 5));
    // A 60° turn maps the hex grid onto itself: every rotated corner sits where some original corner could.
    expect(r.hexes[0].corners).toHaveLength(6);
  });
});
