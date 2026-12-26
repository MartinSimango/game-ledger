import { describe, expect, it } from 'vitest';
import { applyHexEntry, entryIsPending, parseNumberToken, parseTerrainKey } from '../src/engine/entry';
import { game } from './helpers';

describe('keyboard hex entry', () => {
  it('parses terrain letters case-insensitively, with aliases', () => {
    expect(parseTerrainKey('w')).toBe('wood');
    expect(parseTerrainKey('L')).toBe('wood');
    expect(parseTerrainKey('G')).toBe('wheat');
    expect(parseTerrainKey('c')).toBe('brick');
    expect(parseTerrainKey('d')).toBe('desert');
    expect(parseTerrainKey('')).toBeNull();
    expect(parseTerrainKey('x')).toBeUndefined();
  });

  it('accepts 2–12 except 7', () => {
    expect(parseNumberToken('10')).toBe(10);
    expect(parseNumberToken(' 2 ')).toBe(2);
    expect(parseNumberToken('')).toBeNull();
    for (const bad of ['7', '1', '13', '0', 'a', '6.5']) expect(parseNumberToken(bad)).toBeUndefined();
  });

  it('applies terrain + number in one change', () => {
    const r = applyHexEntry(game(), 4, 'o', '8');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.hexes[4]).toEqual({ id: 4, terrain: 'ore', number: 8 });
  });

  it('desert ignores the number and takes the robber', () => {
    const r = applyHexEntry(game(), 9, 'D', '5');
    expect(r.ok && r.state.hexes[9]).toEqual({ id: 9, terrain: 'desert', number: null });
    expect(r.ok && r.state.robberHex).toBe(9);
  });

  it('reports which field is wrong', () => {
    expect(applyHexEntry(game(), 0, 'x', '8')).toMatchObject({ ok: false, field: 'terrain' });
    expect(applyHexEntry(game(), 0, 'w', '7')).toMatchObject({ ok: false, field: 'number' });
  });

  it('letter or number can be saved on its own', () => {
    const numberFirst = applyHexEntry(game(), 0, '', '8');
    expect(numberFirst.ok && numberFirst.state.hexes[0]).toEqual({ id: 0, terrain: null, number: 8 });
    const letterOnly = applyHexEntry(game(), 0, 'w', '');
    expect(letterOnly.ok && letterOnly.state.hexes[0]).toEqual({ id: 0, terrain: 'wood', number: null });
  });

  it('letters-only mode keeps the saved number; numbers-only keeps the letter', () => {
    let r = applyHexEntry(game(), 0, '', '9', 'number');
    if (!r.ok) throw new Error();
    r = applyHexEntry(r.state, 0, 'o', 'ignored', 'terrain');
    expect(r.ok && r.state.hexes[0]).toEqual({ id: 0, terrain: 'ore', number: 9 });
    if (!r.ok) throw new Error();
    r = applyHexEntry(r.state, 0, 'junk', '4', 'number');
    expect(r.ok && r.state.hexes[0]).toEqual({ id: 0, terrain: 'ore', number: 4 });
  });

  it('numbers-only refuses a number on a desert', () => {
    const r = applyHexEntry(game(), 9, 'd', '', 'terrain');
    if (!r.ok) throw new Error();
    expect(applyHexEntry(r.state, 9, '', '5', 'number')).toMatchObject({ ok: false, field: 'number' });
  });

  it('pending only looks at the active field', () => {
    const r = applyHexEntry(game(), 0, 'w', '9');
    if (!r.ok) throw new Error();
    expect(entryIsPending(r.state, 0, 'W', 'garbage', 'terrain')).toBe(false);
    expect(entryIsPending(r.state, 0, 'x', '9', 'number')).toBe(false);
    expect(entryIsPending(r.state, 0, 'W', '10', 'number')).toBe(true);
  });

  it('pending until saved values match', () => {
    const s = game();
    expect(entryIsPending(s, 0, '', '')).toBe(false);
    expect(entryIsPending(s, 0, 'w', '9')).toBe(true);
    const r = applyHexEntry(s, 0, 'w', '9');
    if (!r.ok) throw new Error();
    expect(entryIsPending(r.state, 0, 'W', '9')).toBe(false);
    expect(entryIsPending(r.state, 0, 'W', '10')).toBe(true);
  });
});
