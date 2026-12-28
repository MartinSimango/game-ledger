/**
 * Scrabble rules, as pure functions: the board's premium squares, tile values, and how to score
 * the tiles a player just placed. There's no dictionary on purpose: the players are the judges
 * (see "word rejected" in actions.ts).
 */

export const SIZE = 15;
export const CENTER = 7;
/** A play that uses all seven tiles earns this extra. */
export const BINGO_BONUS = 50;
export const RACK_SIZE = 7;

export type Premium = 'TW' | 'DW' | 'TL' | 'DL';
export type Direction = 'across' | 'down';

/** A tile on the board. A blank is worth 0 but stands for `letter`. */
export interface Cell {
  letter: string;
  blank?: boolean;
}

/** A tile placed in one play. */
export interface PlacedTile extends Cell {
  r: number;
  c: number;
}

export type Board = (Cell | null)[][];

const SPOTS: Record<Premium, [number, number][]> = {
  TW: [[0, 0], [0, 7], [0, 14], [7, 0], [7, 14], [14, 0], [14, 7], [14, 14]],
  DW: [
    [1, 1], [2, 2], [3, 3], [4, 4], [1, 13], [2, 12], [3, 11], [4, 10],
    [13, 1], [12, 2], [11, 3], [10, 4], [13, 13], [12, 12], [11, 11], [10, 10], [7, 7],
  ],
  TL: [[1, 5], [1, 9], [5, 1], [5, 5], [5, 9], [5, 13], [9, 1], [9, 5], [9, 9], [9, 13], [13, 5], [13, 9]],
  DL: [
    [0, 3], [0, 11], [2, 6], [2, 8], [3, 0], [3, 7], [3, 14], [6, 2], [6, 6], [6, 8], [6, 12],
    [7, 3], [7, 11], [8, 2], [8, 6], [8, 8], [8, 12], [11, 0], [11, 7], [11, 14], [12, 6], [12, 8], [14, 3], [14, 11],
  ],
};

const PREMIUMS = new Map<string, Premium>();
for (const [kind, spots] of Object.entries(SPOTS) as [Premium, [number, number][]][]) {
  for (const [r, c] of spots) PREMIUMS.set(`${r},${c}`, kind);
}

export const premiumAt = (r: number, c: number): Premium | null => PREMIUMS.get(`${r},${c}`) ?? null;

/** English-language tile values. */
export const LETTER_VALUES: Record<string, number> = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5, L: 1, M: 3,
  N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10,
};

/** The 100 tiles of the English set ('?' = blank). */
export const TILE_COUNTS: Record<string, number> = {
  A: 9, B: 2, C: 2, D: 4, E: 12, F: 2, G: 3, H: 2, I: 9, J: 1, K: 1, L: 4, M: 2,
  N: 6, O: 8, P: 2, Q: 1, R: 6, S: 4, T: 6, U: 4, V: 2, W: 2, X: 1, Y: 2, Z: 1, '?': 2,
};

export const tileValue = (cell: Cell) => (cell.blank ? 0 : LETTER_VALUES[cell.letter] ?? 0);

export const emptyBoard = (): Board => Array.from({ length: SIZE }, () => Array<Cell | null>(SIZE).fill(null));

export const inBounds = (r: number, c: number) => r >= 0 && r < SIZE && c >= 0 && c < SIZE;

/**
 * Turn what someone typed into tiles. Letters are the new tiles in order; a `?` before a letter
 * makes that tile a blank. Anything else is ignored.
 */
export function parseTyped(typed: string): Cell[] {
  const out: Cell[] = [];
  let blank = false;
  for (const ch of typed.toUpperCase()) {
    if (ch === '?' || ch === '*') blank = true;
    else if (ch >= 'A' && ch <= 'Z') {
      out.push(blank ? { letter: ch, blank: true } : { letter: ch });
      blank = false;
    }
  }
  return out;
}

/**
 * House rule: a blank already on the board can be swapped for the real letter tile. The square then
 * holds an ordinary tile (it scores its letter value from now on). Returns the new board, or an error
 * when a chosen square doesn't hold a blank.
 */
export function applySwaps(board: Board, swaps: { r: number; c: number }[]): Board | { error: string } {
  if (!swaps.length) return board;
  const next = board.map((row) => row.slice());
  for (const { r, c } of swaps) {
    const cell = inBounds(r, c) ? next[r][c] : null;
    if (!cell?.blank) return { error: 'Only a blank tile can be swapped.' };
    next[r][c] = { letter: cell.letter };
  }
  return next;
}

export interface Laid {
  tiles: PlacedTile[];
  error?: string;
}

/**
 * Lay typed letters along a line from (r, c): they fill the free squares in order, stepping over
 * tiles already on the board (so you type only the new tiles).
 */
export function layOut(board: Board, r: number, c: number, dir: Direction, typed: Cell[]): Laid {
  const tiles: PlacedTile[] = [];
  const dr = dir === 'down' ? 1 : 0;
  const dc = dir === 'across' ? 1 : 0;
  let rr = r;
  let cc = c;
  for (const cell of typed) {
    while (inBounds(rr, cc) && board[rr][cc]) {
      rr += dr;
      cc += dc;
    }
    if (!inBounds(rr, cc)) return { tiles, error: 'That runs off the edge of the board.' };
    tiles.push({ ...cell, r: rr, c: cc });
    rr += dr;
    cc += dc;
  }
  return { tiles };
}

export interface ScoredWord {
  word: string;
  score: number;
}

export interface MoveScore {
  words: ScoredWord[];
  bingo: boolean;
  /** Words plus any bingo bonus. */
  total: number;
}

const wordText = (cells: Cell[]) => cells.map((x) => (x.blank ? x.letter.toLowerCase() : x.letter)).join('');

/**
 * Check the placement and work out the words it makes and what they score.
 * `board` is the board before this play. Returns an error message when the play can't be right.
 */
export function scoreMove(board: Board, tiles: PlacedTile[]): MoveScore | { error: string } {
  if (!tiles.length) return { error: 'Type the letters you played.' };
  const firstMove = board.every((row) => row.every((x) => !x));
  const fresh = new Map(tiles.map((t) => [`${t.r},${t.c}`, t]));
  if (fresh.size !== tiles.length) return { error: 'Two tiles on one square.' };
  for (const t of tiles) {
    if (!inBounds(t.r, t.c) || board[t.r][t.c]) return { error: 'That square is taken.' };
  }
  const sameRow = tiles.every((t) => t.r === tiles[0].r);
  const sameCol = tiles.every((t) => t.c === tiles[0].c);
  if (!sameRow && !sameCol) return { error: 'Tiles must be in one row or column.' };

  const at = (r: number, c: number): Cell | null => fresh.get(`${r},${c}`) ?? (inBounds(r, c) ? board[r][c] : null);

  // Every square between the first and last new tile must be filled.
  const rows = tiles.map((t) => t.r);
  const cols = tiles.map((t) => t.c);
  for (let r = Math.min(...rows); r <= Math.max(...rows); r++) {
    for (let c = Math.min(...cols); c <= Math.max(...cols); c++) {
      if (!at(r, c)) return { error: 'There is a gap in the word.' };
    }
  }

  if (firstMove) {
    if (!fresh.has(`${CENTER},${CENTER}`)) return { error: 'The first word must cover the centre star.' };
    if (tiles.length < 2) return { error: 'The first word needs at least two letters.' };
  } else {
    const touches = tiles.some((t) =>
      ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dr, dc]) => inBounds(t.r + dr, t.c + dc) && board[t.r + dr][t.c + dc]));
    if (!touches) return { error: 'The word must connect to tiles already on the board.' };
  }

  // The words this play makes: every run of two or more tiles through a new tile.
  const seen = new Set<string>();
  const words: ScoredWord[] = [];
  for (const t of tiles) {
    for (const dir of ['across', 'down'] as const) {
      const dr = dir === 'down' ? 1 : 0;
      const dc = dir === 'across' ? 1 : 0;
      let r = t.r;
      let c = t.c;
      while (at(r - dr, c - dc)) {
        r -= dr;
        c -= dc;
      }
      const start = `${dir}:${r},${c}`;
      if (seen.has(start)) continue;
      const run: { cell: Cell; r: number; c: number }[] = [];
      while (at(r, c)) {
        run.push({ cell: at(r, c)!, r, c });
        r += dr;
        c += dc;
      }
      if (run.length < 2) continue;
      seen.add(start);
      let sum = 0;
      let multiplier = 1;
      for (const { cell, r: rr, c: cc } of run) {
        let v = tileValue(cell);
        if (fresh.has(`${rr},${cc}`)) {
          const p = premiumAt(rr, cc);
          if (p === 'DL') v *= 2;
          else if (p === 'TL') v *= 3;
          else if (p === 'DW') multiplier *= 2;
          else if (p === 'TW') multiplier *= 3;
        }
        sum += v;
      }
      words.push({ word: wordText(run.map((x) => x.cell)), score: sum * multiplier });
    }
  }
  if (!words.length) return { error: 'That doesn’t make a word.' };
  const bingo = tiles.length >= RACK_SIZE;
  return { words, bingo, total: words.reduce((n, w) => n + w.score, 0) + (bingo ? BINGO_BONUS : 0) };
}
