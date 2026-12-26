import type { LayoutId } from '../types';
import { LAYOUTS } from './layouts';

/** Hex circumradius in SVG units. Pointy-top hexes. */
export const HEX_SIZE = 50;
const HEX_WIDTH = Math.sqrt(3) * HEX_SIZE;
const ROW_HEIGHT = 1.5 * HEX_SIZE;

export interface HexGeom {
  id: number;
  row: number;
  col: number;
  cx: number;
  cy: number;
  corners: [number, number][];
  /** Vertex keys of the 6 corners, in the same order as `corners`. */
  vertexKeys: string[];
}

export interface VertexGeom {
  key: string;
  x: number;
  y: number;
  /** Hexes touching this vertex (1–3). */
  hexIds: number[];
  /** Vertices one edge away (2–3) — used for the distance rule. */
  neighbors: string[];
}

export interface EdgeGeom {
  /** The two vertex keys, sorted, joined with '|'. */
  key: string;
  a: string;
  b: string;
  /** Hexes along this edge: 1 on the coast, 2 inland. */
  hexIds: number[];
}

export interface BoardGeom {
  hexes: HexGeom[];
  vertices: VertexGeom[];
  vertexByKey: Map<string, VertexGeom>;
  edges: EdgeGeom[];
  edgeByKey: Map<string, EdgeGeom>;
  /** The sea frame: one big hexagon around the island (flat top and bottom, like the printed frame). */
  frame: [number, number][];
  viewBox: { x: number; y: number; w: number; h: number };
}

/** Stable key for a point: rounded to 0.1 units so shared corners collapse together. */
function pointKey(x: number, y: number): string {
  return `${Math.round(x * 10)},${Math.round(y * 10)}`;
}

export function edgeKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export const isCoastal = (edge: EdgeGeom) => edge.hexIds.length === 1;

/** Sea between the island and the frame, roomy enough for harbor badges. */
export const SEA_MARGIN = HEX_SIZE * 0.95;
/** Room outside the frame for its border. */
const FRAME_PAD = 8;

/**
 * Six lines, each pushed out past the furthest hex corner in its direction, joined into a hexagon.
 * Works for the stretched 5–6 player board too.
 */
function seaFrame(points: [number, number][]): [number, number][] {
  const cx = points.reduce((t, p) => t + p[0], 0) / points.length;
  const cy = points.reduce((t, p) => t + p[1], 0) / points.length;
  const lines = [-90, -30, 30, 90, 150, 210].map((deg) => {
    const nx = Math.cos((deg * Math.PI) / 180);
    const ny = Math.sin((deg * Math.PI) / 180);
    const d = Math.max(...points.map(([x, y]) => (x - cx) * nx + (y - cy) * ny)) + SEA_MARGIN;
    return { nx, ny, d };
  });
  return lines.map((l1, i) => {
    const l2 = lines[(i + 1) % 6];
    const det = l1.nx * l2.ny - l1.ny * l2.nx;
    const x = (l1.d * l2.ny - l2.d * l1.ny) / det;
    const y = (l1.nx * l2.d - l2.nx * l1.d) / det;
    return [cx + x, cy + y] as [number, number];
  });
}

function viewBoxAround(points: [number, number][]) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs) - FRAME_PAD;
  const y = Math.min(...ys) - FRAME_PAD;
  return { x, y, w: Math.max(...xs) + FRAME_PAD - x, h: Math.max(...ys) + FRAME_PAD - y };
}

const cache = new Map<LayoutId, BoardGeom>();

export function buildBoard(layout: LayoutId): BoardGeom {
  const cached = cache.get(layout);
  if (cached) return cached;

  const rows = LAYOUTS[layout].rows;
  const hexes: HexGeom[] = [];
  const vertexByKey = new Map<string, VertexGeom>();
  const edgeByKey = new Map<string, EdgeGeom>();

  let id = 0;
  rows.forEach((len, row) => {
    for (let col = 0; col < len; col++) {
      // Each row is centred horizontally; adjacent rows differ by one hex,
      // which gives the half-hex offset of a hex grid.
      const cx = (col - (len - 1) / 2) * HEX_WIDTH;
      const cy = row * ROW_HEIGHT;
      const corners: [number, number][] = [];
      const vertexKeys: string[] = [];
      for (let i = 0; i < 6; i++) {
        const angle = ((60 * i - 90) * Math.PI) / 180; // start at top corner
        const x = cx + HEX_SIZE * Math.cos(angle);
        const y = cy + HEX_SIZE * Math.sin(angle);
        corners.push([x, y]);
        const key = pointKey(x, y);
        vertexKeys.push(key);
        let v = vertexByKey.get(key);
        if (!v) {
          v = { key, x, y, hexIds: [], neighbors: [] };
          vertexByKey.set(key, v);
        }
        v.hexIds.push(id);
      }
      // Consecutive corners of a hex share an edge.
      for (let i = 0; i < 6; i++) {
        const a = vertexByKey.get(vertexKeys[i])!;
        const b = vertexByKey.get(vertexKeys[(i + 1) % 6])!;
        if (!a.neighbors.includes(b.key)) a.neighbors.push(b.key);
        if (!b.neighbors.includes(a.key)) b.neighbors.push(a.key);
        const key = edgeKey(a.key, b.key);
        let e = edgeByKey.get(key);
        if (!e) {
          const [ea, eb] = key.split('|');
          e = { key, a: ea, b: eb, hexIds: [] };
          edgeByKey.set(key, e);
        }
        e.hexIds.push(id);
      }
      hexes.push({ id, row, col, cx, cy, corners, vertexKeys });
      id++;
    }
  });

  const vertices = [...vertexByKey.values()];
  const frame = seaFrame(vertices.map((v) => [v.x, v.y]));
  const geom: BoardGeom = {
    hexes,
    vertices,
    vertexByKey,
    edges: [...edgeByKey.values()],
    edgeByKey,
    frame,
    viewBox: viewBoxAround(frame),
  };
  cache.set(layout, geom);
  return geom;
}

const rotatedCache = new Map<string, BoardGeom>();

/** Any angle → 0 ≤ degrees < 360, rounded to 0.1°; NaN/undefined → 0. */
export function normalizeDegrees(degrees: number): number {
  const tenths = Math.round((Number(degrees) || 0) * 10);
  return (((tenths % 3600) + 3600) % 3600) / 10;
}

/** Most tilt allowed: beyond this the board gets too flat to tap. */
export const MAX_TILT = 60;

/** Tilt in whole degrees, 0–MAX_TILT; NaN/undefined → 0. */
export function normalizeTilt(degrees: number): number {
  return Math.min(MAX_TILT, Math.max(0, Math.round(Number(degrees) || 0)));
}

/**
 * The same board turned clockwise by `degrees` around its centre, for drawing it from another
 * player's side of the table, and optionally tilted away by `tilt` degrees: depth is squashed
 * the way the board looks from a seat at the table, so its angles match what you see.
 * Vertex keys are unchanged (buildings still match); only positions move, so text and pieces
 * drawn at those positions stay round and upright.
 */
export function rotateBoard(layout: LayoutId, degrees: number, tilt = 0): BoardGeom {
  const base = buildBoard(layout);
  const deg = normalizeDegrees(degrees);
  const lean = normalizeTilt(tilt);
  if (deg === 0 && lean === 0) return base;
  const cacheKey = `${layout}:${deg}:${lean}`;
  const cached = rotatedCache.get(cacheKey);
  if (cached) return cached;

  const angle = (deg * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const ox = base.viewBox.x + base.viewBox.w / 2;
  const oy = base.viewBox.y + base.viewBox.h / 2;
  const squash = Math.cos((lean * Math.PI) / 180);
  const rot = (x: number, y: number): [number, number] => [
    ox + (x - ox) * cos - (y - oy) * sin,
    oy + ((x - ox) * sin + (y - oy) * cos) * squash,
  ];

  const hexes = base.hexes.map((h) => {
    const [cx, cy] = rot(h.cx, h.cy);
    return { ...h, cx, cy, corners: h.corners.map(([x, y]) => rot(x, y)) };
  });
  const vertices = base.vertices.map((v) => {
    const [x, y] = rot(v.x, v.y);
    return { ...v, x, y };
  });
  const frame = base.frame.map(([x, y]) => rot(x, y));
  const geom: BoardGeom = {
    hexes,
    vertices,
    vertexByKey: new Map(vertices.map((v) => [v.key, v])),
    edges: base.edges,
    edgeByKey: base.edgeByKey,
    frame,
    viewBox: viewBoxAround(frame),
  };
  rotatedCache.set(cacheKey, geom);
  return geom;
}
