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

export interface BoardGeom {
  hexes: HexGeom[];
  vertices: VertexGeom[];
  vertexByKey: Map<string, VertexGeom>;
  viewBox: { x: number; y: number; w: number; h: number };
}

/** Stable key for a point: rounded to 0.1 units so shared corners collapse together. */
function pointKey(x: number, y: number): string {
  return `${Math.round(x * 10)},${Math.round(y * 10)}`;
}

const cache = new Map<LayoutId, BoardGeom>();

export function buildBoard(layout: LayoutId): BoardGeom {
  const cached = cache.get(layout);
  if (cached) return cached;

  const rows = LAYOUTS[layout].rows;
  const hexes: HexGeom[] = [];
  const vertexByKey = new Map<string, VertexGeom>();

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
      }
      hexes.push({ id, row, col, cx, cy, corners, vertexKeys });
      id++;
    }
  });

  const vertices = [...vertexByKey.values()];
  const xs = vertices.map((v) => v.x);
  const ys = vertices.map((v) => v.y);
  const pad = HEX_SIZE * 0.6;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const geom: BoardGeom = {
    hexes,
    vertices,
    vertexByKey,
    viewBox: {
      x: minX,
      y: minY,
      w: Math.max(...xs) + pad - minX,
      h: Math.max(...ys) + pad - minY,
    },
  };
  cache.set(layout, geom);
  return geom;
}
