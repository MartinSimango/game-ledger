import { HEX_SIZE, isCoastal, rotateBoard, type BoardGeom, type EdgeGeom } from '../board/geometry';
import { featureOn, violatesDistance } from '../engine/actions';
import { litVertices } from '../engine/production';
import type { GameState, HarborKind } from '../types';
import { escapeHtml, pips, TERRAIN_STYLE } from './theme';

/** 'view' = read-only (players). */
export type Mode = 'map' | 'build' | 'roads' | 'remove' | 'robber' | 'view';

export const harborLabel = (kind: HarborKind) => (kind === 'any' ? '3:1 any' : `2:1 ${TERRAIN_STYLE[kind].label}`);

/** Edge targets cover the middle of the edge, leaving the ends to corner taps. */
const EDGE_TARGET = 0.62;

function edgeEnds(geom: BoardGeom, edge: EdgeGeom, fraction = 1) {
  const a = geom.vertexByKey.get(edge.a)!;
  const b = geom.vertexByKey.get(edge.b)!;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const f = fraction / 2;
  return {
    x1: mx + (a.x - mx) * 2 * f, y1: my + (a.y - my) * 2 * f,
    x2: mx + (b.x - mx) * 2 * f, y2: my + (b.y - my) * 2 * f,
    mx, my, a, b,
  };
}

const n1 = (v: number) => v.toFixed(1);

/** Where a coastal edge's harbor badge sits: just out to sea, facing away from its hex. */
export function harborSpot(geom: BoardGeom, edge: EdgeGeom) {
  const { a, b, mx, my } = edgeEnds(geom, edge);
  const hex = geom.hexes[edge.hexIds[0]];
  const len = Math.hypot(mx - hex.cx, my - hex.cy) || 1;
  const nx = (mx - hex.cx) / len;
  const ny = (my - hex.cy) / len;
  return { a, b, nx, ny, bx: mx + nx * HEX_SIZE * 0.5, by: my + ny * HEX_SIZE * 0.5 };
}

export interface BoardView {
  mode: Mode;
  selectedHex: number | null;
  /** Number just rolled — matching hexes glow. */
  highlightRoll: number | null;
  /** Turn the board clockwise by this many degrees (per device, display only). */
  rotation: number;
  /** Lean the board away by this many degrees, as seen from a seat at the table (per device). */
  tilt?: number;
  /** The viewer's best numbers: their tokens get a ring. */
  myBest?: number[];
}

const SETTLEMENT = 'M-9,8 L9,8 L9,-3 L0,-11 L-9,-3 Z';
const CITY = 'M-14,9 L14,9 L14,-4 L3,-4 L3,-8 L-5.5,-15 L-14,-8 Z';

export function renderBoard(state: GameState, view: BoardView): string {
  const geom = rotateBoard(state.layout, view.rotation, view.tilt ?? 0);
  const showRoads = featureOn(state, 'roads');
  const showHarbors = featureOn(state, 'harbors');
  const { x, y, w, h } = geom.viewBox;
  const vertexMode = view.mode === 'build' || view.mode === 'remove';
  const parts: string[] = [];

  parts.push(`<svg class="board mode-${view.mode}${view.highlightRoll !== null ? ' has-roll' : ''}" viewBox="${x} ${y} ${w} ${h}" role="img" aria-label="Game board">
    <defs>
      <radialGradient id="hexShade" cx="40%" cy="30%" r="80%">
        <stop offset="0%" stop-color="#fff" stop-opacity=".22"/>
        <stop offset="70%" stop-color="#fff" stop-opacity="0"/>
        <stop offset="100%" stop-color="#000" stop-opacity=".18"/>
      </radialGradient>
      <linearGradient id="seaFill" x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0%" stop-color="#2d7f98"/>
        <stop offset="100%" stop-color="#1b5a70"/>
      </linearGradient>
      <pattern id="waves" width="34" height="18" patternUnits="userSpaceOnUse">
        <path d="M2 11 q6 -6 12 0 t12 0" fill="none" stroke="#bfe6ee" stroke-opacity=".16" stroke-width="1.4" stroke-linecap="round"/>
      </pattern>
      <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="5" result="b"/>
        <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    </defs>`);

  // Sea inside the frame, then a sandy beach so the island reads as one piece of land.
  const frame = geom.frame.map(([px, py]) => `${n1(px)},${n1(py)}`).join(' ');
  parts.push(`<g class="sea" pointer-events="none">
    <polygon class="sea-water" points="${frame}"/>
    <polygon points="${frame}" fill="url(#waves)"/>
    <polygon class="frame-wood" points="${frame}"/>
    <polygon class="frame-inner" points="${frame}"/>
  </g><g class="beach" pointer-events="none">`);
  for (const hex of geom.hexes) {
    const grown = hex.corners.map(([px, py]) => `${n1(hex.cx + (px - hex.cx) * 1.1)},${n1(hex.cy + (py - hex.cy) * 1.1)}`).join(' ');
    parts.push(`<polygon points="${grown}"/>`);
  }
  parts.push('</g>');

  // Hexes
  for (const hex of geom.hexes) {
    const tile = state.hexes[hex.id];
    const points = hex.corners.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
    const fill = tile.terrain ? TERRAIN_STYLE[tile.terrain].fill : 'none';
    const robbed = state.robberHex === hex.id;
    const hit = view.highlightRoll !== null && tile.number === view.highlightRoll;
    const cls = [
      'hex',
      tile.terrain ? `t-${tile.terrain}` : 'unset',
      view.selectedHex === hex.id ? 'selected' : '',
      hit ? (robbed ? 'hit robbed' : 'hit') : '',
    ].join(' ');
    const label = tile.terrain ? TERRAIN_STYLE[tile.terrain].label : 'Unset hex';

    parts.push(`<g class="${cls}" data-action="hex" data-hex="${hex.id}">
      <title>${label}${tile.number ? ` ${tile.number}` : ''}</title>
      <polygon class="hex-base" points="${points}" fill="${fill}"/>
      ${tile.terrain ? `<polygon points="${points}" fill="url(#hexShade)" pointer-events="none"/>` : ''}
      <polygon class="hex-edge" points="${points}" fill="none"/>`);

    if (tile.terrain === null) {
      parts.push(`<text class="hex-q" x="${hex.cx}" y="${hex.cy}">?</text>`);
    } else if (tile.number !== null) {
      const hot = tile.number === 6 || tile.number === 8;
      const n = pips(tile.number);
      const dots = Array.from({ length: n }, (_, i) => {
        const dx = (i - (n - 1) / 2) * 4.2;
        return `<circle cx="${hex.cx + dx}" cy="${hex.cy + 10.5}" r="1.5"/>`;
      }).join('');
      const mine = view.myBest?.includes(tile.number) ? ' mine' : '';
      parts.push(`<g class="token${hot ? ' hot' : ''}${hit ? ' rolled' : ''}${mine}" pointer-events="none">
        ${hit && !robbed ? `<circle class="roll-ring" cx="${hex.cx}" cy="${hex.cy}" r="${HEX_SIZE * 0.38}"/>` : ''}
        <circle class="token-disc" cx="${hex.cx}" cy="${hex.cy}" r="${HEX_SIZE * 0.38}"/>
        <text x="${hex.cx}" y="${hex.cy - 1.5}">${tile.number}</text>
        <g class="pips">${dots}</g>
      </g>`);
    } else if (tile.terrain === 'desert') {
      parts.push(`<text class="hex-q desert" x="${hex.cx}" y="${hex.cy + 2}">desert</text>`);
    }
    parts.push(`</g>`);
  }

  // Robber
  if (state.robberHex !== null) {
    const hex = geom.hexes[state.robberHex];
    const rx = hex.cx - HEX_SIZE * 0.55;
    const ry = hex.cy + 4;
    parts.push(`<g class="robber" pointer-events="none" transform="translate(${rx} ${ry})">
      <ellipse cx="0" cy="13" rx="9" ry="3" fill="#000" opacity=".35"/>
      <path d="M-8,12 Q-9,-2 -4,-5 Q-7,-9 -6,-12 A6,6 0 1 1 6,-12 Q7,-9 4,-5 Q9,-2 8,12 Z"/>
    </g>`);
  }

  // Harbors: a badge just off the coast with two piers to the edge's corners.
  if (showHarbors) {
    for (const [key, kind] of Object.entries(state.harbors ?? {})) {
      const edge = geom.edgeByKey.get(key);
      if (!edge || !isCoastal(edge)) continue;
      const { a, b, nx, ny, bx, by } = harborSpot(geom, edge);
      const label = kind === 'any' ? '3:1' : TERRAIN_STYLE[kind].icon;
      parts.push(`<g class="harbor h-${kind}" pointer-events="none">
        <title>Harbor ${harborLabel(kind)}</title>
        <line class="pier" x1="${n1(bx)}" y1="${n1(by)}" x2="${n1(a.x)}" y2="${n1(a.y)}"/>
        <line class="pier" x1="${n1(bx)}" y1="${n1(by)}" x2="${n1(b.x)}" y2="${n1(b.y)}"/>
        <circle class="harbor-disc" cx="${n1(bx)}" cy="${n1(by)}" r="12.5" ${kind === 'any' ? '' : `style="--h:${TERRAIN_STYLE[kind].fill}"`}/>
        <text class="harbor-label${kind === 'any' ? ' any' : ''}" x="${n1(bx)}" y="${n1(by)}">${label}</text>
        ${kind === 'any' ? '' : `<text class="harbor-rate" x="${n1(bx + nx * 19)}" y="${n1(by + ny * 19)}">2:1</text>`}
      </g>`);
    }
  }

  // Roads
  if (showRoads) {
    for (const [key, owner] of Object.entries(state.roads ?? {})) {
      const edge = geom.edgeByKey.get(key);
      const player = state.players[owner];
      if (!edge || !player) continue;
      const e = edgeEnds(geom, edge, 0.78);
      const coords = `x1="${n1(e.x1)}" y1="${n1(e.y1)}" x2="${n1(e.x2)}" y2="${n1(e.y2)}"`;
      parts.push(`<g class="road" pointer-events="none"><title>${escapeHtml(player.name)} road</title>
        <line class="road-outline" ${coords}/>
        <line class="road-fill" ${coords} stroke="${player.color}"/>
      </g>`);
    }
  }

  // Buildings
  const lit = litVertices(state, view.highlightRoll);
  for (const [key, b] of Object.entries(state.buildings)) {
    const v = geom.vertexByKey.get(key);
    const player = state.players[b.player];
    if (!v || !player) continue;
    const illegal = violatesDistance(state, key);
    parts.push(`<g class="building${illegal ? ' illegal' : ''}${lit.has(key) ? ' lit' : ''}" pointer-events="none" transform="translate(${v.x.toFixed(1)} ${v.y.toFixed(1)})">
      <title>${escapeHtml(player.name)} ${b.type}${illegal ? ' (breaks distance rule)' : ''}</title>
      ${illegal ? '<circle class="illegal-ring" r="17"/>' : ''}
      <path d="${b.type === 'city' ? CITY : SETTLEMENT}" fill="${player.color}"/>
    </g>`);
  }

  // Harbor spots out at sea while editing the map: tap an empty one to place, a harbor to change it.
  if (view.mode === 'map' && showHarbors) {
    for (const edge of geom.edges) {
      if (!isCoastal(edge)) continue;
      const { bx, by } = harborSpot(geom, edge);
      const taken = state.harbors?.[edge.key] !== undefined;
      parts.push(`<g class="harbor-spot${taken ? ' taken' : ''}" data-action="edge" data-key="${edge.key}">
        <title>${taken ? 'Tap to remove or change this harbor' : 'Tap to put a harbor here'}</title>
        <circle class="spot-hit" cx="${n1(bx)}" cy="${n1(by)}" r="14"/>
        ${taken ? '' : `<circle class="spot-dot" cx="${n1(bx)}" cy="${n1(by)}" r="4"/>`}
      </g>`);
    }
  }

  // Edge tap targets: roads (any edge), remove (existing roads).
  const edgeMode = (view.mode === 'roads' || view.mode === 'remove') && showRoads;
  if (edgeMode) {
    for (const edge of geom.edges) {
      const road = state.roads?.[edge.key];
      if (view.mode === 'remove' && road === undefined) continue;
      const taken = road !== undefined;
      const e = edgeEnds(geom, edge, EDGE_TARGET);
      parts.push(`<g class="edge${taken ? ' taken' : ''}" data-action="edge" data-key="${edge.key}">
        <line class="edge-hit" x1="${n1(e.x1)}" y1="${n1(e.y1)}" x2="${n1(e.x2)}" y2="${n1(e.y2)}"/>
        ${taken ? '' : `<circle class="edge-dot" cx="${n1(e.mx)}" cy="${n1(e.my)}" r="3.2"/>`}
      </g>`);
    }
  }

  // Corner tap targets (only while building/removing)
  if (vertexMode) {
    for (const v of geom.vertices) {
      const occupied = state.buildings[v.key] !== undefined;
      const removable = view.mode === 'remove' && occupied;
      const usable = view.mode === 'build' || removable;
      if (!usable) continue;
      const tooClose = view.mode === 'build' && !occupied && !state.allowDistanceBreak && violatesDistance(state, v.key);
      parts.push(`<g class="vtx${occupied ? ' occupied' : ''}${tooClose ? ' too-close' : ''}" data-action="vertex" data-key="${v.key}">
        <circle class="vtx-hit" cx="${v.x.toFixed(1)}" cy="${v.y.toFixed(1)}" r="13" fill="transparent"/>
        ${occupied ? '' : `<circle class="vtx-dot" cx="${v.x.toFixed(1)}" cy="${v.y.toFixed(1)}" r="4"/>`}
      </g>`);
    }
  }

  parts.push('</svg>');
  return parts.join('');
}
