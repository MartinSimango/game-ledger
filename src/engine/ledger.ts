/**
 * The game's ledger: a plain-language record of everything that happened ("Red built a road",
 * "10 rolled: Blue +2 wheat"). Entries are worked out by comparing the game before and after
 * each change, so every action is covered without each one having to log itself.
 */
import { buildBoard } from '../board/geometry';
import type { GameState, HarborKind, Hand, LedgerEntry, Terrain } from '../types';
import { RESOURCES } from '../types';
import { gameStarted } from './actions';
import { pointsFor } from './points';
import { describeScrabble } from './scrabble/ledger';

export const MAX_LEDGER = 5000;

const TERRAIN_NAME: Record<Terrain, string> = { wood: 'Wood', brick: 'Brick', sheep: 'Sheep', wheat: 'Wheat', ore: 'Ore', desert: 'Desert' };
export const harborName = (k: HarborKind) => (k === 'any' ? '3:1 harbor' : `2:1 ${TERRAIN_NAME[k].toLowerCase()} harbor`);

function newId(): string {
  return (crypto.randomUUID?.() ?? `${Math.random()}${Date.now()}`).replace(/[^a-z0-9]/gi, '').slice(0, 12);
}

type Draft = Omit<LedgerEntry, 'id' | 'at'>;

/** "Wheat 6", "Desert", or "an empty hex". */
function hexName(state: GameState, id: number): string {
  const h = state.hexes[id];
  if (!h?.terrain) return 'an empty hex';
  return h.number ? `${TERRAIN_NAME[h.terrain]} ${h.number}` : TERRAIN_NAME[h.terrain];
}

/** Where a corner is: the hexes around it, plus a harbor if it touches one. */
function cornerName(state: GameState, key: string): string {
  const geom = buildBoard(state.layout);
  const v = geom.vertexByKey.get(key);
  if (!v) return '';
  const hexes = v.hexIds.map((id) => hexName(state, id)).join(' · ');
  const harbor = state.features?.harbors
    ? Object.entries(state.harbors ?? {}).find(([e]) => e.split('|').includes(key))?.[1]
    : undefined;
  return ` on ${hexes}${harbor ? ` (${harborName(harbor)})` : ''}`;
}

function roadName(state: GameState, key: string): string {
  const e = buildBoard(state.layout).edgeByKey.get(key);
  return e ? ` by ${e.hexIds.map((id) => hexName(state, id)).join(' · ')}` : '';
}

/** What changed between two versions of the game, as ledger entries (without ids/times). */
export function describeChange(prev: GameState, next: GameState): Draft[] {
  if (next.game === 'scrabble') return describeScrabble(prev, next);
  const out: Draft[] = [];

  if (!gameStarted(prev) && gameStarted(next)) out.push({ kind: 'start', text: 'Catan game started' });

  // Map: one entry per hex for small edits, a summary for shuffles.
  const changed = next.hexes.filter((h, i) => h.terrain !== prev.hexes[i]?.terrain || h.number !== prev.hexes[i]?.number);
  if (changed.length > 3) {
    const terrain = next.hexes.some((h, i) => h.terrain !== prev.hexes[i]?.terrain);
    // A terrain-only shuffle moves at most the tokens displaced by deserts (two at most).
    const numbers = next.hexes.filter((h, i) => h.number !== prev.hexes[i]?.number).length > 2;
    out.push({ kind: 'map', text: terrain && numbers ? 'Map dealt: terrain and numbers' : terrain ? 'Terrain shuffled' : 'Numbers shuffled' });
  } else {
    for (const h of changed) out.push({ kind: 'map', text: h.terrain ? `Hex ${h.id + 1} set to ${hexName(next, h.id)}` : `Hex ${h.id + 1} cleared` });
  }

  // Harbors
  const before = prev.harbors ?? {};
  const after = next.harbors ?? {};
  const harborKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const harborChanges = [...harborKeys].filter((k) => before[k] !== after[k]);
  if (harborChanges.length > 2) {
    out.push({ kind: 'harbor', text: Object.keys(before).length ? 'Harbors shuffled' : `${Object.keys(after).length} harbors placed` });
  } else {
    for (const k of harborChanges) {
      out.push({
        kind: 'harbor',
        text: !before[k] ? `${cap(harborName(after[k]))} added`
          : !after[k] ? `${cap(harborName(before[k]))} removed`
          : `${cap(harborName(before[k]))} changed to ${harborName(after[k])}`,
      });
    }
  }

  // Buildings
  const buildKeys = new Set([...Object.keys(prev.buildings), ...Object.keys(next.buildings)]);
  for (const k of buildKeys) {
    const a = prev.buildings[k];
    const b = next.buildings[k];
    if (a?.type === b?.type && a?.player === b?.player) continue;
    if (!a && b) out.push({ kind: b.type, player: b.player, text: `built a ${b.type}${cornerName(next, k)}` });
    else if (a && !b) out.push({ kind: 'removed', player: a.player, text: `lost a ${a.type}${cornerName(prev, k)} (taken off the board)` });
    else if (a && b && a.type === 'settlement' && b.type === 'city') out.push({ kind: 'city', player: b.player, text: `upgraded to a city${cornerName(next, k)}` });
    else if (a && b) out.push({ kind: 'removed', player: b.player, text: `had a city turned back into a settlement${cornerName(next, k)}` });
  }

  // Roads
  const r0 = prev.roads ?? {};
  const r1 = next.roads ?? {};
  for (const k of new Set([...Object.keys(r0), ...Object.keys(r1)])) {
    if (r0[k] === r1[k]) continue;
    if (r0[k] !== undefined) out.push({ kind: 'removed', player: r0[k], text: `lost a road${roadName(prev, k)} (taken off the board)` });
    if (r1[k] !== undefined) out.push({ kind: 'road', player: r1[k], text: `built a road${roadName(next, k)}` });
  }

  // Robber (its automatic placement while the map is laid out isn't news)
  if (gameStarted(prev) && prev.robberHex !== next.robberHex && next.robberHex !== null) {
    out.push({ kind: 'robber', text: `Robber moved to ${hexName(next, next.robberHex)}` });
  }

  // Rolls: a new entry at the top of the roll log.
  const roll = next.rollLog[0];
  if (roll && !prev.rollLog.some((r) => r.at === roll.at && r.roll === roll.roll)) {
    out.push({ kind: 'roll', roll: roll.roll, paid: roll.paid, blocked: roll.blocked });
  }

  // Awards
  for (const [kind, label] of [['largestArmy', 'Largest army'], ['longestRoad', 'Longest road']] as const) {
    const a = prev.awards?.[kind] ?? null;
    const b = next.awards?.[kind] ?? null;
    if (a === b) continue;
    if (b !== null) out.push({ kind: 'award', player: b, text: `took ${label}${a !== null ? ` from ${next.players[a]?.name ?? 'another player'}` : ''}` });
    else if (a !== null) out.push({ kind: 'award', player: a, text: `no longer holds ${label}` });
  }

  // End of the game
  if (!prev.ended && next.ended) {
    const w = next.ended.winner;
    out.push(w !== null
      ? { kind: 'end', player: w, text: `won the game with ${plural(pointsFor(next)[w]?.total ?? 0, 'point')} on the board` }
      : { kind: 'end', text: 'Game ended' });
  }

  // Options
  for (const f of ['roads', 'harbors'] as const) {
    if (!!prev.features?.[f] !== !!next.features?.[f]) out.push({ kind: 'option', text: `${cap(f)} ${next.features?.[f] ? 'shown' : 'hidden'}` });
  }
  if (!!prev.allowDistanceBreak !== !!next.allowDistanceBreak) {
    out.push({ kind: 'option', text: next.allowDistanceBreak ? 'Distance-rule breaks allowed' : 'Distance rule enforced again' });
  }
  return out;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Add entries to a state (returns a new state; unchanged when there's nothing to add). */
export function addEntries(state: GameState, drafts: Draft[], at = Date.now()): GameState {
  if (!drafts.length) return state;
  const entries = drafts.map((d) => ({ id: newId(), at, ...d }));
  return { ...state, ledger: [...(state.ledger ?? []), ...entries].slice(-MAX_LEDGER) };
}

/** `next` with ledger entries describing how it differs from `prev`. */
export function withLedger(prev: GameState, next: GameState): GameState {
  if (next === prev) return next;
  // Start from prev's ledger: next may carry an older copy (e.g. built from a stale clone).
  return addEntries({ ...next, ledger: prev.ledger ?? [] }, describeChange(prev, next));
}

/** "+2 wheat, +1 ore" style summary of a hand. */
export function handText(hand: Hand): string {
  return RESOURCES.filter((r) => hand[r] > 0).map((r) => `${hand[r]} ${r}`).join(', ');
}
