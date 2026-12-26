/**
 * Replay: the server keeps every saved version of the game (without its ledger) together with the
 * id of the ledger's last entry at that moment. This works out which saved board belongs to each
 * entry of the current ledger.
 */
import type { LedgerEntry } from './types';

export interface SavedVersion {
  v: number;
  /** Id of the ledger's last entry when this version was saved. */
  last: string | null;
  at: number;
}

/**
 * For each ledger entry (oldest first), the version to show: the board saved right after it, or
 * if several changes were saved together, the first save that includes it. null = not saved yet.
 * Entry ids are unique, so a version whose last entry is in this ledger had exactly this ledger
 * up to that entry (undone branches never match).
 */
export function frameVersions(ledger: LedgerEntry[], versions: SavedVersion[]): (number | null)[] {
  const position = new Map(ledger.map((e, i) => [e.id, i]));
  const atPosition: (number | null)[] = ledger.map(() => null);
  for (const ver of versions) {
    const i = ver.last === null ? undefined : position.get(ver.last);
    // Several versions can end on the same entry (e.g. undo then redo): keep the latest.
    if (i !== undefined && (atPosition[i] === null || ver.v > atPosition[i]!)) atPosition[i] = ver.v;
  }
  const frames: (number | null)[] = ledger.map(() => null);
  let next: number | null = null;
  for (let i = ledger.length - 1; i >= 0; i--) {
    if (atPosition[i] !== null) next = atPosition[i];
    frames[i] = next;
  }
  return frames;
}
