import { describe, expect, it } from 'vitest';
import { buildBoard } from '../src/board/geometry';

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
});
