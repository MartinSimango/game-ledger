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

export const PLAYER_COLORS = ['#d23f31', '#2f6bd1', '#ee8f1c', '#f4f1e8', '#3e9a4f', '#7a4a2b'];
export const DEFAULT_NAMES = ['Red', 'Blue', 'Orange', 'White', 'Green', 'Brown'];

/** Number of probability dots under a number token. */
export const pips = (n: number) => 6 - Math.abs(7 - n);

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
