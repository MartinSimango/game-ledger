/**
 * Turning a tap on the 3D board into the same action a tap on the flat board would make.
 * Pure (no three.js): the 3D view finds where the tap meets the table, in board coordinates,
 * and this picks the hex, corner or edge, using the same rules as the 2D tap targets.
 */
import { HEX_SIZE, type BoardGeom } from '../board/geometry';
import { featureOn } from '../engine/actions';
import type { GameState } from '../types';
import type { Mode } from '../ui/board';

export type Pick = { action: 'hex'; hex: string } | { action: 'vertex' | 'edge'; key: string };

/** How close a tap must be to a corner or the middle of an edge. */
export const CORNER_REACH = HEX_SIZE * 0.42;
export const EDGE_REACH = HEX_SIZE * 0.36;

function nearest<T>(items: T[], at: (t: T) => [number, number], x: number, y: number, reach: number) {
  let best: { item: T; d: number } | null = null;
  for (const item of items) {
    const [px, py] = at(item);
    const d = Math.hypot(px - x, py - y);
    if (d <= reach && (!best || d < best.d)) best = { item, d };
  }
  return best;
}

/** The action for a tap at board point (x, y) in this mode, or null when there's nothing there. */
export function pickTarget(x: number, y: number, mode: Mode, state: GameState, geom: BoardGeom): Pick | null {
  const roads = featureOn(state, 'roads');
  const mid = (key: string): [number, number] => {
    const e = geom.edgeByKey.get(key)!;
    const a = geom.vertexByKey.get(e.a)!;
    const b = geom.vertexByKey.get(e.b)!;
    return [(a.x + b.x) / 2, (a.y + b.y) / 2];
  };

  if (mode === 'robber') {
    const hit = nearest(geom.hexes, (h) => [h.cx, h.cy], x, y, HEX_SIZE);
    return hit ? { action: 'hex', hex: String(hit.item.id) } : null;
  }
  if (mode === 'build') {
    // Every corner the 2D board offers: empty (too-close ones too: tapping explains why) or a settlement.
    const corners = geom.vertices.filter((v) => state.buildings[v.key]?.type !== 'city');
    const hit = nearest(corners, (v) => [v.x, v.y], x, y, CORNER_REACH);
    return hit ? { action: 'vertex', key: hit.item.key } : null;
  }
  if (mode === 'roads') {
    if (!roads) return null;
    const hit = nearest(geom.edges.map((e) => e.key), mid, x, y, EDGE_REACH);
    return hit ? { action: 'edge', key: hit.item } : null;
  }
  if (mode === 'remove') {
    const corner = nearest(geom.vertices.filter((v) => state.buildings[v.key]), (v) => [v.x, v.y], x, y, CORNER_REACH);
    const road = roads ? nearest(Object.keys(state.roads ?? {}).filter((k) => geom.edgeByKey.has(k)), mid, x, y, EDGE_REACH) : null;
    if (corner && (!road || corner.d <= road.d)) return { action: 'vertex', key: corner.item.key };
    return road ? { action: 'edge', key: road.item } : null;
  }
  return null;
}
