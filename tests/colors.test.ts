import { describe, expect, it } from 'vitest';
import { PLAYER_COLORS, seatColors, takeColor } from '../src/ui/theme';

const [red, blue, white] = PLAYER_COLORS;

describe('player colours', () => {
  it('keeps the colours asked for and replaces repeats and ones outside the set', () => {
    const seats = seatColors([blue.toUpperCase(), blue, '#123456', red]);
    expect(seats.slice(0, 4)).toEqual([blue, white, PLAYER_COLORS[3], red]);
    expect([...seats].sort()).toEqual([...PLAYER_COLORS].sort());
  });

  it('swaps seats when a taken colour is picked', () => {
    expect(takeColor(seatColors(), 0, blue).slice(0, 2)).toEqual([blue, red]);
    expect(takeColor(seatColors(), 0, '#123456')).toEqual(seatColors());
  });
});
