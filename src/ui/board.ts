import { HEX_SIZE, rotateBoard } from '../board/geometry';
import { violatesDistance } from '../engine/actions';
import type { GameState } from '../types';
import { escapeHtml, pips, TERRAIN_STYLE } from './theme';

/** 'view' = read-only (players). */
export type Mode = 'map' | 'build' | 'remove' | 'robber' | 'view';

export interface BoardView {
  mode: Mode;
  selectedHex: number | null;
  /** Number just rolled — matching hexes glow. */
  highlightRoll: number | null;
  /** Turn the board clockwise by this many degrees (per device, display only). */
  rotation: number;
  /** The viewer's best numbers: their tokens get a ring. */
  myBest?: number[];
}

const SETTLEMENT = 'M-9,8 L9,8 L9,-3 L0,-11 L-9,-3 Z';
const CITY = 'M-14,9 L14,9 L14,-4 L3,-4 L3,-8 L-5.5,-15 L-14,-8 Z';

export function renderBoard(state: GameState, view: BoardView): string {
  const geom = rotateBoard(state.layout, view.rotation);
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
      <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="5" result="b"/>
        <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    </defs>`);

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

  // Buildings
  for (const [key, b] of Object.entries(state.buildings)) {
    const v = geom.vertexByKey.get(key);
    const player = state.players[b.player];
    if (!v || !player) continue;
    const illegal = violatesDistance(state, key);
    parts.push(`<g class="building${illegal ? ' illegal' : ''}" pointer-events="none" transform="translate(${v.x.toFixed(1)} ${v.y.toFixed(1)})">
      <title>${escapeHtml(player.name)} ${b.type}${illegal ? ' (breaks distance rule)' : ''}</title>
      ${illegal ? '<circle class="illegal-ring" r="17"/>' : ''}
      <path d="${b.type === 'city' ? CITY : SETTLEMENT}" fill="${player.color}"/>
    </g>`);
  }

  // Corner tap targets (only while building/removing)
  if (vertexMode) {
    for (const v of geom.vertices) {
      const occupied = state.buildings[v.key] !== undefined;
      const removable = view.mode === 'remove' && occupied;
      const usable = view.mode === 'build' ? state.buildings[v.key]?.type !== 'city' : removable;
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
