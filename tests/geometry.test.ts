import { describe, expect, it } from 'vitest';
import { buildBoard, edgeKey, isCoastal, MAX_TILT, normalizeDegrees, normalizeTilt, rotateBoard, SEA_MARGIN } from '../src/board/geometry';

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

describe('board edges', () => {
  it('standard board has 72 edges, 30 on the coast', () => {
    const g = buildBoard('base');
    expect(g.edges).toHaveLength(72);
    expect(g.edges.filter(isCoastal)).toHaveLength(30);
  });

  it('5–6 player board: edges = vertices + hexes − 1, and 6 × hexes = 2 × inland + coast', () => {
    const g = buildBoard('ext56');
    expect(g.edges).toHaveLength(80 + 30 - 1);
    const coast = g.edges.filter(isCoastal).length;
    expect(6 * 30).toBe(2 * (g.edges.length - coast) + coast);
  });

  it('edge keys are order-independent and join neighbouring corners', () => {
    const g = buildBoard('base');
    for (const e of g.edges) {
      expect(edgeKey(e.b, e.a)).toBe(e.key);
      expect(g.vertexByKey.get(e.a)!.neighbors).toContain(e.b);
    }
  });

  it('rotation keeps the edges', () => {
    expect(rotateBoard('base', 90).edges.map((e) => e.key)).toEqual(buildBoard('base').edges.map((e) => e.key));
  });
});

describe('sea frame', () => {
  /** Distance from point p inside the convex polygon to its nearest side. */
  function insideBy(poly: [number, number][], [px, py]: [number, number]): number {
    return Math.min(...poly.map(([ax, ay], i) => {
      const [bx, by] = poly[(i + 1) % poly.length];
      const len = Math.hypot(bx - ax, by - ay);
      // Positive when p is on the inner side (polygon wound clockwise in SVG's y-down space).
      return ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / len;
    }));
  }

  for (const layout of ['base', 'ext56'] as const) {
    it(`${layout}: one hexagon with every corner at least the sea margin inside`, () => {
      const g = buildBoard(layout);
      expect(g.frame).toHaveLength(6);
      for (const v of g.vertices) expect(insideBy(g.frame, [v.x, v.y])).toBeGreaterThanOrEqual(SEA_MARGIN - 0.01);
    });
  }

  it('flat top and bottom, and rotation keeps its shape', () => {
    const g = buildBoard('base');
    const ys = g.frame.map((p) => p[1]);
    const top = Math.min(...ys);
    expect(ys.filter((y) => Math.abs(y - top) < 1e-6)).toHaveLength(2);
    const side = (f: [number, number][]) => f.map(([x, y], i) => Math.hypot(f[(i + 1) % 6][0] - x, f[(i + 1) % 6][1] - y).toFixed(3));
    expect(side(rotateBoard('base', 33).frame)).toEqual(side(g.frame));
  });
});

describe('tilt', () => {
  const spread = (g: ReturnType<typeof buildBoard>, axis: 0 | 1) => {
    const v = g.vertices.map((p) => (axis ? p.y : p.x));
    return Math.max(...v) - Math.min(...v);
  };

  it('no tilt is the plain board', () => {
    expect(rotateBoard('base', 0, 0)).toBe(buildBoard('base'));
    expect(normalizeTilt(NaN)).toBe(0);
    expect(normalizeTilt(99)).toBe(MAX_TILT);
  });

  it('60° halves the depth and keeps the width; keys unchanged', () => {
    const flat = buildBoard('base');
    const tilted = rotateBoard('base', 0, 60);
    expect(spread(tilted, 1)).toBeCloseTo(spread(flat, 1) / 2, 6);
    expect(spread(tilted, 0)).toBeCloseTo(spread(flat, 0), 6);
    expect(tilted.vertices.map((v) => v.key)).toEqual(flat.vertices.map((v) => v.key));
    expect(tilted.edges).toBe(flat.edges);
  });

  it('a tile gets wider than tall by 1 / cos(tilt)', () => {
    const c = rotateBoard('base', 0, 40).hexes[9].corners;
    const w = Math.max(...c.map((p) => p[0])) - Math.min(...c.map((p) => p[0]));
    const h = Math.max(...c.map((p) => p[1])) - Math.min(...c.map((p) => p[1]));
    expect(w / h).toBeCloseTo((Math.sqrt(3) / 2) / Math.cos((40 * Math.PI) / 180), 6);
  });

  it('the frame stays inside the viewBox at any rotation and tilt', () => {
    for (const [deg, t] of [[0, 30], [45, 50], [90, 60], [200, 15]]) {
      const g = rotateBoard('ext56', deg, t);
      const { x, y, w, h } = g.viewBox;
      for (const [px, py] of g.frame) {
        expect(px).toBeGreaterThanOrEqual(x);
        expect(px).toBeLessThanOrEqual(x + w);
        expect(py).toBeGreaterThanOrEqual(y);
        expect(py).toBeLessThanOrEqual(y + h);
      }
    }
  });
});
