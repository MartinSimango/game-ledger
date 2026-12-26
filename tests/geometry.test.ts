import { describe, expect, it } from 'vitest';
import { buildBoard, normalizeDegrees, rotateBoard } from '../src/board/geometry';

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

  it('rotating by any angle keeps vertex keys and adjacency and moves positions', () => {
    const base = buildBoard('ext56');
    const r = rotateBoard('ext56', 37);
    expect(r.vertices.map((v) => v.key)).toEqual(base.vertices.map((v) => v.key));
    expect(r.vertices[0].neighbors).toEqual(base.vertices[0].neighbors);
    expect(r.vertices[0].x).not.toBeCloseTo(base.vertices[0].x);
    expect(rotateBoard('ext56', 360)).toBe(base);
    expect(rotateBoard('ext56', -15)).toBe(rotateBoard('ext56', 345));
    // Distances between neighbouring corners don't change.
    const a = r.vertices[0];
    const b = r.vertexByKey.get(a.neighbors[0])!;
    const a0 = base.vertices[0];
    const b0 = base.vertexByKey.get(a0.neighbors[0])!;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(Math.hypot(a0.x - b0.x, a0.y - b0.y));
  });

  it('normalises angles', () => {
    expect(normalizeDegrees(-15)).toBe(345);
    expect(normalizeDegrees(725)).toBe(5);
    expect(normalizeDegrees(NaN)).toBe(0);
    expect(normalizeDegrees(12.345)).toBe(12.3);
  });
});
