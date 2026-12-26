import type { GameState, Terrain } from '../types';
import { setHexNumber, setHexTerrain } from './actions';

/** Keyboard letters for terrains. First letter listed per terrain is the one shown in the UI. */
export const TERRAIN_KEYS: Record<string, Terrain> = {
  w: 'wood',
  l: 'wood', // lumber
  b: 'brick',
  c: 'brick', // clay
  s: 'sheep',
  g: 'wheat', // grain
  o: 'ore',
  d: 'desert',
};

export const TERRAIN_HOTKEY: Record<Terrain, string> = {
  wood: 'W',
  brick: 'B',
  sheep: 'S',
  wheat: 'G',
  ore: 'O',
  desert: 'D',
};

/** '' → null (blank), known letter → terrain, anything else → undefined (invalid). */
export function parseTerrainKey(input: string): Terrain | null | undefined {
  const ch = input.trim().toLowerCase();
  if (ch === '') return null;
  return TERRAIN_KEYS[ch];
}

/** '' → null, '2'–'12' except '7' → number, anything else → undefined (invalid). */
export function parseNumberToken(input: string): number | null | undefined {
  const s = input.trim();
  if (s === '') return null;
  if (!/^\d{1,2}$/.test(s)) return undefined;
  const n = Number(s);
  return n >= 2 && n <= 12 && n !== 7 ? n : undefined;
}

export function hexEntryText(state: GameState, hexId: number): { terrain: string; number: string } {
  const hex = state.hexes[hexId];
  return {
    terrain: hex.terrain ? TERRAIN_HOTKEY[hex.terrain] : '',
    number: hex.number !== null ? String(hex.number) : '',
  };
}

/** Which field(s) the keyboard entry is working on. */
export type EntryFields = 'both' | 'terrain' | 'number';

const usesTerrain = (f: EntryFields) => f !== 'number';
const usesNumber = (f: EntryFields) => f !== 'terrain';

/** True when the typed values in the active field(s) differ from what's saved (Enter not pressed yet). */
export function entryIsPending(
  state: GameState,
  hexId: number,
  terrainText: string,
  numberText: string,
  fields: EntryFields = 'both',
): boolean {
  const hex = state.hexes[hexId];
  const terrain = usesTerrain(fields) ? parseTerrainKey(terrainText) : hex.terrain;
  const number = usesNumber(fields) ? parseNumberToken(numberText) : hex.number;
  if (terrain === undefined || number === undefined) return true;
  const effectiveNumber = terrain === 'desert' ? null : number;
  return hex.terrain !== terrain || hex.number !== effectiveNumber;
}

export type EntryResult = { ok: true; state: GameState } | { ok: false; error: string; field: 'terrain' | 'number' };

/**
 * Validate the typed letter and/or number and apply them to the hex as one change.
 * Either field may be saved on its own: a blank field in 'both' mode leaves that part of
 * the hex unset, and in 'terrain' / 'number' mode the other field is left untouched.
 */
export function applyHexEntry(
  state: GameState,
  hexId: number,
  terrainText: string,
  numberText: string,
  fields: EntryFields = 'both',
): EntryResult {
  const hex = state.hexes[hexId];
  const terrain = usesTerrain(fields) ? parseTerrainKey(terrainText) : hex.terrain;
  if (terrain === undefined) {
    return { ok: false, field: 'terrain', error: `"${terrainText.trim()}" isn't a terrain. Use W, B, S, G, O or D.` };
  }
  const number = usesNumber(fields) ? parseNumberToken(numberText) : hex.number;
  if (number === undefined) {
    return { ok: false, field: 'number', error: 'The number must be 2–6 or 8–12.' };
  }
  if (fields === 'number' && terrain === 'desert' && number !== null) {
    return { ok: false, field: 'number', error: 'This hex is a desert, so it has no number.' };
  }
  let next = setHexTerrain(state, hexId, terrain);
  if (terrain !== 'desert') next = setHexNumber(next, hexId, number);
  return { ok: true, state: next };
}
