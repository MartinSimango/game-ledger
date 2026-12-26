import { LAYOUTS } from '../board/layouts';
import { RESOURCES, type Hand, type LayoutId, type Resource } from '../types';

export function emptyHand(): Hand {
  return { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
}

export function fullBank(layout: LayoutId): Hand {
  const n = LAYOUTS[layout].bankPerResource;
  return { wood: n, brick: n, sheep: n, wheat: n, ore: n };
}

export function handTotal(hand: Hand): number {
  return RESOURCES.reduce((sum, r) => sum + hand[r], 0);
}

export interface Shortage {
  resource: Resource;
  owed: number;
  available: number;
  /** Player indices who were owed this resource. */
  recipients: number[];
  /** 'nobody': several players owed, none paid. 'partial': one player got what was left. */
  outcome: 'nobody' | 'partial';
}

/**
 * Official bank shortage rule: if the bank can't cover everyone owed a resource,
 * nobody receives that resource — unless only one player is owed it, in which
 * case they get whatever remains.
 */
export function applyShortageRule(owed: Hand[], bank: Hand): { paid: Hand[]; shortages: Shortage[] } {
  const paid = owed.map(() => emptyHand());
  const shortages: Shortage[] = [];

  for (const res of RESOURCES) {
    const recipients = owed.flatMap((h, i) => (h[res] > 0 ? [i] : []));
    const total = recipients.reduce((sum, i) => sum + owed[i][res], 0);
    if (total === 0) continue;

    if (total <= bank[res]) {
      for (const i of recipients) paid[i][res] = owed[i][res];
    } else if (recipients.length === 1) {
      paid[recipients[0]][res] = bank[res];
      shortages.push({ resource: res, owed: total, available: bank[res], recipients, outcome: 'partial' });
    } else {
      shortages.push({ resource: res, owed: total, available: bank[res], recipients, outcome: 'nobody' });
    }
  }
  return { paid, shortages };
}
