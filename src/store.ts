/**
 * Browser storage under the app's name, with a fallback to the names it had before.
 * Reads try `game-ledger/…` first, then the older prefixes, so a device that already has
 * game-master credentials or settings from an earlier version keeps them. Writes always use
 * the current name.
 */
const PREFIX = 'game-ledger/';
/** Newest first: each is a name the app had before. */
const OLD_PREFIXES = ['hex-ledger/', 'settlers-counter/', 'roll-ledger/'];

type Area = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function make(area: () => Area) {
  return {
    get(name: string): string | null {
      const a = area();
      const now = a.getItem(PREFIX + name);
      if (now !== null) return now;
      for (const old of OLD_PREFIXES) {
        const v = a.getItem(old + name);
        if (v !== null) return v;
      }
      return null;
    },
    set(name: string, value: string): void {
      area().setItem(PREFIX + name, value);
    },
    /** Removes the value under every name, so an old copy can't come back. */
    remove(name: string): void {
      const a = area();
      a.removeItem(PREFIX + name);
      for (const old of OLD_PREFIXES) a.removeItem(old + name);
    },
  };
}

export const local = make(() => localStorage);
export const session = make(() => sessionStorage);
