import { describe, expect, it } from 'vitest';
import { buildBoard } from '../src/board/geometry';
import { placeBuilding, placeRoad, setFeature, startGame } from '../src/engine/actions';
import { shuffleMap } from '../src/engine/random';
import { CORNER_REACH, pickTarget } from '../src/three/pick';
import { game } from './helpers';

const g = buildBoard('base');
const base = () => setFeature(startGame(shuffleMap(game(), { separateRed: false }).state), 'roads', true);
const v = g.vertices[20];
const e = g.edges[30];
const mid = () => {
  const a = g.vertexByKey.get(e.a)!;
  const b = g.vertexByKey.get(e.b)!;
  return [(a.x + b.x) / 2, (a.y + b.y) / 2] as const;
};

describe('3D tap picking', () => {
  it('robber mode picks the hex under the tap', () => {
    const h = g.hexes[7];
    expect(pickTarget(h.cx + 5, h.cy - 8, 'robber', base(), g)).toEqual({ action: 'hex', hex: '7' });
  });

  it('build mode picks the nearest corner within reach, and nothing further away', () => {
    expect(pickTarget(v.x + 3, v.y - 2, 'build', base(), g)).toEqual({ action: 'vertex', key: v.key });
    const centre = g.hexes[9];
    expect(pickTarget(centre.cx, centre.cy, 'build', base(), g)).toBeNull(); // middle of a hex: no corner near
    expect(CORNER_REACH).toBeLessThan(25); // corners are 50 apart: reach never covers two
  });

  it('build mode skips cities (nothing more to build), like the 2D targets', () => {
    const s = placeBuilding(placeBuilding(base(), v.key, 0), v.key, 0);
    const hit = pickTarget(v.x, v.y, 'build', s, g);
    expect(hit?.action === 'vertex' && hit.key === v.key).toBe(false);
  });

  it('roads mode picks the edge by its middle; off when roads are hidden', () => {
    const [mx, my] = mid();
    expect(pickTarget(mx, my + 2, 'roads', base(), g)).toEqual({ action: 'edge', key: e.key });
    expect(pickTarget(mx, my, 'roads', setFeature(base(), 'roads', false), g)).toBeNull();
  });

  it('remove mode picks pieces only: buildings or roads', () => {
    const [mx, my] = mid();
    expect(pickTarget(v.x, v.y, 'remove', base(), g)).toBeNull();
    const s = placeRoad(placeBuilding(base(), v.key, 1), e.key, 1);
    expect(pickTarget(v.x, v.y, 'remove', s, g)).toEqual({ action: 'vertex', key: v.key });
    expect(pickTarget(mx, my, 'remove', s, g)).toEqual({ action: 'edge', key: e.key });
  });

  it('viewing and map modes never act', () => {
    expect(pickTarget(v.x, v.y, 'view', base(), g)).toBeNull();
    expect(pickTarget(v.x, v.y, 'map', base(), g)).toBeNull();
  });
});
