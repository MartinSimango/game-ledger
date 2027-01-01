import type { Resource, Terrain } from '../types';

export const TERRAIN_STYLE: Record<Terrain, { fill: string; label: string; icon: string }> = {
  wood: { fill: '#3f6b3a', label: 'Wood', icon: '🌲' },
  brick: { fill: '#b65a37', label: 'Brick', icon: '🧱' },
  sheep: { fill: '#9dbb63', label: 'Sheep', icon: '🐑' },
  wheat: { fill: '#e2b44c', label: 'Wheat', icon: '🌾' },
  ore: { fill: '#7f8790', label: 'Ore', icon: '🪨' },
  desert: { fill: '#dcc89a', label: 'Desert', icon: '🏜️' },
};

export const resIcon = (r: Resource) => TERRAIN_STYLE[r].icon;
export const resLabel = (r: Resource) => TERRAIN_STYLE[r].label;

/** The only colours a player can have: one each, so no two players in a game share one. */
export const PLAYER_PALETTE = [
  { value: '#d23f31', label: 'Red' },
  { value: '#2f6bd1', label: 'Blue' },
  { value: '#f4f1e8', label: 'White' },
  { value: '#ee8f1c', label: 'Orange' },
  { value: '#3e9a4f', label: 'Green' },
  { value: '#7a4a2b', label: 'Brown' },
];
export const PLAYER_COLORS = PLAYER_PALETTE.map((c) => c.value);

/**
 * One colour per seat, always the whole palette in some order. Each seat keeps the colour asked for
 * if it's in the palette and not already taken, and otherwise gets the first one left.
 */
export function seatColors(wanted: readonly string[] = []): string[] {
  const asked = wanted.map((c) => c.toLowerCase());
  const own = PLAYER_COLORS.map((_, i) => (PLAYER_COLORS.includes(asked[i]) && asked.indexOf(asked[i]) === i ? asked[i] : null));
  const left = PLAYER_COLORS.filter((c) => !own.includes(c));
  return own.map((c) => c ?? left.shift()!);
}

/** Give a seat a colour; whoever had it takes the seat's old one. */
export function takeColor(colors: readonly string[], seat: number, color: string): string[] {
  const next = [...colors];
  const from = next.indexOf(color.toLowerCase());
  if (from >= 0) [next[seat], next[from]] = [next[from], next[seat]];
  return next;
}

/** A row of colour dots to pick one from. */
export function colorPicker(name: string, selected: string, label: string, attrs = ''): string {
  return `<div class="color-pick" role="radiogroup" aria-label="${escapeHtml(label)}">${PLAYER_PALETTE.map((c) => `
    <label title="${c.label}"><input type="radio" name="${name}" value="${c.value}" ${selected.toLowerCase() === c.value ? 'checked' : ''} aria-label="${c.label}" ${attrs}/><span style="--c:${c.value}"></span></label>`).join('')}
  </div>`;
}

/** Number of probability dots under a number token. */
export const pips = (n: number) => 6 - Math.abs(7 - n);

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
