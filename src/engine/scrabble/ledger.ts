/** Ledger entries for a Scrabble game: what each new turn was, in plain words. */
import type { GameState, LedgerEntry, ScrabbleTurn } from '../../types';
import { boardOf, totals, turnsOf } from './actions';

type Draft = Omit<LedgerEntry, 'id' | 'at'>;

const pts = (n: number) => `${n} point${Math.abs(n) === 1 ? '' : 's'}`;

/** "swapped the blank E for a real E", or several. */
function swapText(prev: GameState, t: ScrabbleTurn): string {
  const board = boardOf(prev);
  const letters = (t.swaps ?? []).map(({ r, c }) => board[r]?.[c]?.letter ?? '?');
  return letters.length === 1 ? `swapped the blank ${letters[0]} for a real ${letters[0]}` : `swapped blanks (${letters.join(', ')}) for real tiles`;
}

function playText(t: ScrabbleTurn): string {
  const words = t.words ?? [];
  const main = words[0]?.word ?? '';
  const parts = words.length > 1 ? words.map((w) => `${w.word} ${w.score}`) : [];
  if (t.bingo) parts.push('+50 for using all seven tiles');
  if (t.override) parts.push('score set by the game master');
  return `played ${main} for ${pts(t.score)}${parts.length ? ` (${parts.join(', ')})` : ''}`;
}

export function describeScrabble(prev: GameState, next: GameState): Draft[] {
  const out: Draft[] = [];
  const before = turnsOf(prev);
  const after = turnsOf(next);

  // A play challenged off the board: the last turn gained `rejected`.
  before.forEach((t, i) => {
    if (!t.rejected && after[i]?.rejected) {
      out.push({ kind: 'challenge', player: t.player, text: `had ${t.words?.[0]?.word ?? 'the word'} taken off the board (word not allowed, ${pts(t.score)} removed)` });
    }
  });

  for (const t of after.slice(before.length)) {
    if (t.kind === 'play') {
      out.push({ kind: 'play', player: t.player, text: `${t.swaps?.length ? `${swapText(prev, t)} and ` : ''}${playText(t)}` });
    } else if (t.kind === 'swap') out.push({ kind: 'swap', player: t.player, text: swapText(prev, t) });
    else if (t.kind === 'pass') out.push({ kind: 'pass', player: t.player, text: 'passed' });
    else if (t.kind === 'exchange') out.push({ kind: 'exchange', player: t.player, text: 'exchanged tiles' });
    else if (t.kind === 'skip') out.push({ kind: 'challenge', player: t.player, text: t.note ?? 'lost a turn' });
    else out.push({ kind: 'adjust', player: t.player, text: t.note ?? `${t.score >= 0 ? 'gained' : 'lost'} ${pts(Math.abs(t.score))}` });
  }

  if (!prev.ended && next.ended) {
    const w = next.ended.winner;
    out.push(w !== null
      ? { kind: 'end', player: w, text: `won the game with ${pts(totals(next)[w] ?? 0)}` }
      : { kind: 'end', text: 'Game ended in a tie' });
  }
  return out;
}
