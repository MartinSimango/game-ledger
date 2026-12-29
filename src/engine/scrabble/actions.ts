/**
 * Scrabble game actions. A Scrabble game keeps only its list of turns (`state.scrabble.turns`);
 * the board, scores and whose turn it is are all worked out from that, so undo, replay and the
 * ledger need nothing special.
 */
import type { GameState, ScrabbleTile, ScrabbleTurn } from '../../types';
import { newGame } from '../actions';
import {
  applySwaps, type Board, type Cell, type Direction, emptyBoard, layOut, parseTyped, type PlacedTile, scoreMove,
  type MoveScore, TILE_COUNTS, tileValue,
} from './rules';

export const MAX_SCRABBLE_PLAYERS = 4;

export const isScrabble = (s: GameState) => s.game === 'scrabble';

export function newScrabbleGame(players: { name: string; color: string; memberId?: string }[]): GameState {
  return { ...newGame('base', players), game: 'scrabble', scrabble: { turns: [] }, started: true, mapLocked: true };
}

export const turnsOf = (s: GameState): ScrabbleTurn[] => s.scrabble?.turns ?? [];

/** Everything on the board right now (rejected plays are off it). */
export function boardOf(s: GameState): Board {
  const board = emptyBoard();
  for (const t of turnsOf(s)) {
    if (t.rejected) continue;
    for (const { r, c } of t.swaps ?? []) {
      const cell = board[r][c];
      if (cell?.blank) board[r][c] = { letter: cell.letter };
    }
    if (t.kind !== 'play') continue;
    for (const tile of t.tiles ?? []) board[tile.r][tile.c] = { letter: tile.letter, ...(tile.blank ? { blank: true } : {}) };
  }
  return board;
}

/** Points for each player: all their turns that count. */
export function totals(s: GameState): number[] {
  const sums = s.players.map(() => 0);
  for (const t of turnsOf(s)) if (!t.rejected && sums[t.player] !== undefined) sums[t.player] += t.score;
  return sums;
}

/** Whose turn it is: the player after whoever last played, passed or lost a turn. */
export function currentPlayer(s: GameState): number {
  const turns = turnsOf(s);
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].kind !== 'adjust') return (turns[i].player + 1) % s.players.length;
  }
  return 0;
}

export interface Preview {
  tiles: PlacedTile[];
  score: MoveScore | null;
  error: string | null;
}

/** The board as it is once these blanks are swapped for real tiles. */
export function boardWithSwaps(s: GameState, swaps: { r: number; c: number }[]): Board | { error: string } {
  return applySwaps(boardOf(s), swaps);
}

/** What typing `typed` from (r, c) would do (after any blank swaps), for the live preview. */
export function previewMove(s: GameState, r: number, c: number, dir: Direction, typed: string, swaps: { r: number; c: number }[] = []): Preview {
  const cells = parseTyped(typed);
  if (!cells.length) return { tiles: [], score: null, error: null };
  const board = boardWithSwaps(s, swaps);
  if ('error' in board) return { tiles: [], score: null, error: board.error };
  const laid = layOut(board, r, c, dir, cells);
  if (laid.error) return { tiles: laid.tiles, score: null, error: laid.error };
  const result = scoreMove(board, laid.tiles);
  return 'error' in result ? { tiles: laid.tiles, score: null, error: result.error } : { tiles: laid.tiles, score: result, error: null };
}

const clean = (tiles: PlacedTile[]): ScrabbleTile[] =>
  tiles.map((t) => ({ r: t.r, c: t.c, letter: t.letter, ...(t.blank ? { blank: true } : {}) }));

function addTurn(s: GameState, turn: Omit<ScrabbleTurn, 'at'>, at = Date.now()): GameState {
  return { ...s, scrabble: { turns: [...turnsOf(s), { ...turn, at }] } };
}

const canPlay = (s: GameState, player: number) => isScrabble(s) && !s.ended && !!s.players[player];

/** Play tiles. `scoreOverride` is for house rules or a correction; it replaces the worked-out score. */
export function playTiles(
  s: GameState, player: number, tiles: PlacedTile[], scoreOverride?: number, swaps: { r: number; c: number }[] = [],
): GameState {
  if (!canPlay(s, player)) return s;
  const board = boardWithSwaps(s, swaps);
  if ('error' in board) return s;
  const result = scoreMove(board, tiles);
  if ('error' in result) return s;
  const override = scoreOverride !== undefined && Number.isFinite(scoreOverride) && scoreOverride !== result.total;
  return addTurn(s, {
    player, kind: 'play', tiles: clean(tiles), words: result.words,
    ...(swaps.length ? { swaps: swaps.map(({ r, c }) => ({ r, c })) } : {}),
    score: override ? Math.round(scoreOverride!) : result.total,
    ...(result.bingo ? { bingo: true } : {}), ...(override ? { override: true } : {}),
  });
}

/** A turn spent only swapping blanks for the real letters (scores nothing). */
export function swapBlanks(s: GameState, player: number, swaps: { r: number; c: number }[]): GameState {
  if (!canPlay(s, player) || !swaps.length) return s;
  const board = boardWithSwaps(s, swaps);
  if ('error' in board) return s;
  return addTurn(s, { player, kind: 'swap', score: 0, swaps: swaps.map(({ r, c }) => ({ r, c })) });
}

/** Squares holding a blank right now (the ones that can be swapped). */
export function blanksOnBoard(s: GameState): { r: number; c: number; letter: string }[] {
  const out: { r: number; c: number; letter: string }[] = [];
  boardOf(s).forEach((row, r) => row.forEach((cell, c) => { if (cell?.blank) out.push({ r, c, letter: cell.letter }); }));
  return out;
}

export const passTurn = (s: GameState, player: number) =>
  canPlay(s, player) ? addTurn(s, { player, kind: 'pass', score: 0 }) : s;

export const exchangeTiles = (s: GameState, player: number) =>
  canPlay(s, player) ? addTurn(s, { player, kind: 'exchange', score: 0 }) : s;

/** A player loses their turn (for example after a failed challenge). */
export const skipTurn = (s: GameState, player: number, note: string) =>
  canPlay(s, player) ? addTurn(s, { player, kind: 'skip', score: 0, note }) : s;

/** The last play was challenged and the word is not allowed: its tiles come off and it scores nothing. */
export function rejectLastPlay(s: GameState): GameState {
  if (!isScrabble(s) || s.ended) return s;
  const turns = turnsOf(s);
  const last = turns[turns.length - 1];
  if (!last || last.kind !== 'play' || last.rejected) return s;
  return { ...s, scrabble: { turns: [...turns.slice(0, -1), { ...last, rejected: true }] } };
}

export function canRejectLastPlay(s: GameState): boolean {
  const last = turnsOf(s)[turnsOf(s).length - 1];
  return isScrabble(s) && !s.ended && last?.kind === 'play' && !last.rejected;
}

/** Points left on a player's rack, from the letters they list ('?' or a space for a blank). */
export const rackValue = (letters: string): number =>
  parseTyped(letters).reduce((n, cell) => n + tileValue(cell), 0);

/**
 * End of the game: each player loses the value of the tiles left on their rack, and the player who
 * went out (if any) gains the total of everyone else's. Then the game is over; the highest total wins.
 */
const points = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

export function finishScrabble(s: GameState, remaining: number[], outPlayer: number | null, at = Date.now()): GameState {
  if (!isScrabble(s) || s.ended) return s;
  let next = s;
  let fromOthers = 0;
  s.players.forEach((_, p) => {
    const left = Math.max(0, Math.round(remaining[p] ?? 0));
    if (left === 0) return;
    if (p !== outPlayer) fromOthers += left;
    next = addTurn(next, { player: p, kind: 'adjust', score: -left, note: `lost ${points(left)} for tiles left on the rack` }, at);
  });
  if (outPlayer !== null && s.players[outPlayer] && fromOthers > 0) {
    next = addTurn(next, { player: outPlayer, kind: 'adjust', score: fromOthers, note: `gained ${points(fromOthers)} for going out` }, at);
  }
  const sums = totals(next);
  const best = Math.max(...sums);
  const leaders = sums.map((v, i) => (v === best ? i : -1)).filter((i) => i >= 0);
  return { ...next, ended: { at, winner: leaders.length === 1 ? leaders[0] : null } };
}

// ── Numbers for the stats tab ───────────────────────────────────────────────

export interface ScrabbleStats {
  plays: number;
  average: number;
  bingos: number;
  best: { word: string; score: number } | null;
}

export function statsFor(s: GameState): ScrabbleStats[] {
  return s.players.map((_, p) => {
    const plays = turnsOf(s).filter((t) => t.player === p && t.kind === 'play' && !t.rejected);
    const best = plays.reduce<ScrabbleStats['best']>((b, t) => (!b || t.score > b.score ? { word: t.words?.[0]?.word ?? '', score: t.score } : b), null);
    return {
      plays: plays.length,
      average: plays.length ? plays.reduce((n, t) => n + t.score, 0) / plays.length : 0,
      bingos: plays.filter((t) => t.bingo).length,
      best,
    };
  });
}

/** Letters not yet on the board (in the bag or on someone's rack), as counts per letter ('?' = blank). */
export function unseenTiles(s: GameState): Record<string, number> {
  const left: Record<string, number> = { ...TILE_COUNTS };
  for (const row of boardOf(s)) {
    for (const cell of row as (Cell | null)[]) {
      if (!cell) continue;
      const key = cell.blank ? '?' : cell.letter;
      left[key] = Math.max(0, (left[key] ?? 0) - 1);
    }
  }
  return left;
}
