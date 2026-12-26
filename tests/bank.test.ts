import { describe, expect, it } from 'vitest';
import { applyShortageRule, emptyHand } from '../src/engine/bank';
import type { Hand } from '../src/types';

const hand = (h: Partial<Hand>): Hand => ({ ...emptyHand(), ...h });

describe('bank shortage rule', () => {
  it('pays everyone when the bank has enough', () => {
    const { paid, shortages } = applyShortageRule([hand({ ore: 2 }), hand({ ore: 1 })], hand({ ore: 3 }));
    expect(paid.map((h) => h.ore)).toEqual([2, 1]);
    expect(shortages).toEqual([]);
  });

  it('pays nobody when several players are owed more than the bank holds', () => {
    const { paid, shortages } = applyShortageRule(
      [hand({ ore: 2, wood: 1 }), hand({ ore: 2 })],
      hand({ ore: 3, wood: 5 }),
    );
    expect(paid.map((h) => h.ore)).toEqual([0, 0]);
    expect(paid[0].wood).toBe(1); // other resources unaffected
    expect(shortages).toEqual([
      { resource: 'ore', owed: 4, available: 3, recipients: [0, 1], outcome: 'nobody' },
    ]);
  });

  it('gives a single owed player whatever is left', () => {
    const { paid, shortages } = applyShortageRule([hand({}), hand({ wheat: 3 })], hand({ wheat: 1 }));
    expect(paid[1].wheat).toBe(1);
    expect(shortages[0].outcome).toBe('partial');
  });
});
