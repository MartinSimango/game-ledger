/** Scrabble screens: the board, the move panel, scores, stats and the end-of-game box. */
import {
  blanksOnBoard, boardOf, canRejectLastPlay, currentPlayer, previewMove, rackValue, statsFor, totals, turnsOf, unseenTiles,
  type Preview,
} from '../engine/scrabble/actions';
import { CENTER, type Direction, LETTER_VALUES, premiumAt, SIZE, TILE_COUNTS, tileValue } from '../engine/scrabble/rules';
import type { GameState } from '../types';
import { escapeHtml } from './theme';

/** What the game master is in the middle of typing, plus the end-of-game box. */
export interface ScrabbleUI {
  /** Where the next word starts (null = nowhere chosen yet). */
  r: number | null;
  c: number | null;
  dir: Direction;
  /** Letters typed so far; a `?` before a letter makes it a blank. */
  typed: string;
  /** Score typed in by hand, when it should differ from the worked-out one. */
  score: string;
  /** Who is playing (null = whoever's turn it is). */
  player: number | null;
  /** House rule: blanks on the board to swap for the real letter this turn. */
  swaps: { r: number; c: number }[];
  /** Taps on the board pick blanks to swap instead of where the word starts. */
  swapMode: boolean;
  /** The end-of-game box: tiles left per player, and who went out. */
  end: { racks: string[]; out: number | null } | null;
}

export const newScrabbleUI = (): ScrabbleUI => ({ r: null, c: null, dir: 'across', typed: '', score: '', player: null, swaps: [], swapMode: false, end: null });

export const activePlayer = (state: GameState, ui: ScrabbleUI) => ui.player ?? currentPlayer(state);

export function previewFor(state: GameState, ui: ScrabbleUI): Preview {
  if (ui.r === null || ui.c === null) return { tiles: [], score: null, error: null };
  return previewMove(state, ui.r, ui.c, ui.dir, ui.typed, ui.swaps);
}

// ── Board ───────────────────────────────────────────────────────────────────

const CELL = 40;
const PAD = 6;
const SPAN = SIZE * CELL + PAD * 2;

const PREMIUM_SHORT = { TW: 'TW', DW: 'DW', TL: 'TL', DL: 'DL' } as const;

export interface ScrabbleBoardOptions {
  /** Taps choose where a word starts. */
  editable: boolean;
  ui?: ScrabbleUI | null;
  /** Degrees to turn the board on screen (this device only), like turning the real board. */
  rotation?: number;
}

/** Scale that keeps a square board inside its own box at any angle. */
export const fitFor = (degrees: number) => {
  const a = (degrees * Math.PI) / 180;
  return 1 / (Math.abs(Math.cos(a)) + Math.abs(Math.sin(a)));
};

export function renderScrabbleBoard(state: GameState, opts: ScrabbleBoardOptions): string {
  const board = boardOf(state);
  const swapping = new Set((opts.ui?.swaps ?? []).map((x) => `${x.r},${x.c}`));
  const turns = turnsOf(state);
  const lastPlay = [...turns].reverse().find((t) => t.kind === 'play' && !t.rejected);
  const lastKeys = new Set((lastPlay?.tiles ?? []).map((t) => `${t.r},${t.c}`));
  const ui = opts.ui ?? null;
  const preview = ui ? previewFor(state, ui) : null;
  const ghost = new Map((preview?.tiles ?? []).map((t) => [`${t.r},${t.c}`, t]));
  const parts: string[] = [];

  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const x = PAD + c * CELL;
      const y = PAD + r * CELL;
      const p = premiumAt(r, c);
      const cell = board[r][c];
      const key = `${r},${c}`;
      const g = ghost.get(key);
      const start = ui && ui.r === r && ui.c === c;
      const act = opts.editable ? ` data-action="sb-cell" data-r="${r}" data-c="${c}"` : '';
      parts.push(`<g class="sb-sq${p ? ` p-${p}` : ''}${opts.editable ? ' tap' : ''}"${act}>
        <rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="3" class="sb-bg"/>
        ${!cell && !g && p ? `<text x="${x + CELL / 2}" y="${y + CELL / 2 + 4}" class="sb-prem">${r === CENTER && c === CENTER ? '★' : PREMIUM_SHORT[p]}</text>` : ''}
        ${!cell && !g && !p && r === CENTER && c === CENTER ? `<text x="${x + CELL / 2}" y="${y + CELL / 2 + 6}" class="sb-star">★</text>` : ''}
        ${cell ? tile(x, y, cell.letter, !!cell.blank && !swapping.has(key), `sb-tile${lastKeys.has(key) ? ' last' : ''}${swapping.has(key) ? ' swapping' : ''}${ui?.swapMode && cell.blank ? ' swappable' : ''}`) : ''}
        ${g ? tile(x, y, g.letter, !!g.blank, 'sb-tile ghost') : ''}
        ${start ? `<rect x="${x + 1.5}" y="${y + 1.5}" width="${CELL - 3}" height="${CELL - 3}" rx="3" class="sb-start"/>
          ${!g ? `<text x="${x + CELL / 2}" y="${y + CELL / 2 + 6}" class="sb-arrow">${ui!.dir === 'across' ? '→' : '↓'}</text>` : ''}` : ''}
      </g>`);
    }
  }
  const rot = opts.rotation ?? 0;
  return `<svg class="sb-board" style="--sb-rot:${rot}deg;--sb-fit:${fitFor(rot).toFixed(4)}" viewBox="0 0 ${SPAN} ${SPAN}" role="img" aria-label="Scrabble board">
    <rect x="0" y="0" width="${SPAN}" height="${SPAN}" rx="14" class="sb-frame"/>
    ${parts.join('')}
  </svg>`;
}

function tile(x: number, y: number, letter: string, blank: boolean, cls: string): string {
  const v = tileValue({ letter, blank });
  return `<g class="${cls}${blank ? ' blank' : ''}">
    <rect x="${x + 2}" y="${y + 2}" width="${CELL - 4}" height="${CELL - 4}" rx="4"/>
    <text x="${x + CELL / 2 - 1}" y="${y + CELL / 2 + 7}" class="sb-letter">${letter}</text>
    ${blank ? '' : `<text x="${x + CELL - 6}" y="${y + CELL - 6}" class="sb-value">${v}</text>`}
  </g>`;
}

// ── Move panel ──────────────────────────────────────────────────────────────

/** The live words-and-score line under the letters box. */
export function renderPreview(state: GameState, ui: ScrabbleUI): string {
  const board = boardOf(state);
  const swapNote = ui.swaps.length
    ? `<span class="sb-swapnote">🔁 Swapping ${ui.swaps.map(({ r, c }) => `the blank ${board[r]?.[c]?.letter ?? '?'}`).join(', ')} for the real tile${ui.swaps.length === 1 ? '' : 's'}</span>`
    : '';
  const hasLetters = !!ui.typed.replace(/[^a-z]/gi, '');
  if (ui.swapMode && !hasLetters) {
    return swapNote || '<span class="muted">Tap a blank on the board to swap it for the real letter tile.</span>';
  }
  if (ui.r === null) return `${swapNote}<span class="muted">Tap the square where the word starts.</span>`;
  const pv = previewFor(state, ui);
  if (!hasLetters) return `${swapNote}<span class="muted">Type the new tiles you placed (a <b>?</b> before a letter makes it a blank).</span>`;
  if (pv.error) return `${swapNote}<span class="roll-error">${escapeHtml(pv.error)}</span>`;
  const sc = pv.score!;
  const manual = Number(ui.score);
  const shown = ui.score.trim() !== '' && Number.isFinite(manual) ? manual : sc.total;
  return `${swapNote}<b class="sb-total">${shown} points</b>${shown !== sc.total ? ` <small class="muted">(worked out ${sc.total})</small>` : ''}
    <span class="sb-words">${sc.words.map((w) => `<span class="sb-word">${escapeHtml(w.word)} <i>${w.score}</i></span>`).join('')}${sc.bingo ? '<span class="sb-word bingo">+50 all seven tiles</span>' : ''}</span>`;
}

export function renderMovePanel(state: GameState, ui: ScrabbleUI): string {
  const who = activePlayer(state, ui);
  const turn = currentPlayer(state);
  const pv = previewFor(state, ui);
  const ready = !!pv.score;
  const hasLetters = !!ui.typed.replace(/[^a-z]/gi, '');
  const canSwap = blanksOnBoard(state).length > 0 || ui.swaps.length > 0 || ui.swapMode;
  return `
  <section class="panel sb-move">
    <h2>${escapeHtml(state.players[who]?.name ?? 'Player')}’s move ${who === turn ? '' : '<small>(not their turn)</small>'}</h2>
    <div class="player-chips" role="group" aria-label="Who is playing">
      ${state.players.map((p, i) => `<button class="chip-mini ${who === i ? 'on' : ''}" data-action="sb-player" data-player="${i}" aria-pressed="${who === i}"><span class="swatch" style="--c:${p.color}"></span>${escapeHtml(p.name)}${i === turn ? ' ▶' : ''}</button>`).join('')}
    </div>
    <div class="sb-letters-row">
      <input id="sb-letters" class="sb-letters" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false"
        placeholder="New tiles, e.g. QUI?Z" value="${escapeHtml(ui.typed)}" aria-label="Tiles placed"/>
      <button class="btn small ghost" data-action="sb-dir" title="Direction of the word">${ui.dir === 'across' ? '→ Across' : '↓ Down'}</button>
      <button class="btn small ghost" data-action="sb-blank" title="The next letter is a blank tile">Blank</button>
    </div>
    <p id="sb-preview" class="sb-preview" aria-live="polite">${renderPreview(state, ui)}</p>
    <label class="sb-score-row">Score <input id="sb-score" type="text" inputmode="numeric" placeholder="auto" value="${escapeHtml(ui.score)}" aria-label="Score, if it differs from the one worked out"/> <small class="muted">only if house rules differ</small></label>
    <div class="sb-actions">
      <button id="sb-play" class="btn primary" data-action="sb-play" ${ready ? '' : 'disabled'}>Play word</button>
      <button class="btn ghost" data-action="sb-pass">Pass</button>
      <button class="btn ghost" data-action="sb-exchange">Exchanged tiles</button>
    </div>
    <div class="sb-actions">
      <button class="btn ghost" data-action="sb-reject" ${canRejectLastPlay(state) ? '' : 'disabled'} title="The last word was challenged and isn't allowed: take it off and score nothing">Word rejected</button>
      <button class="btn ghost" data-action="sb-failed" title="A challenge failed: the challenger loses their turn">Challenge failed</button>
      <button class="btn ghost" data-action="sb-clear">Clear</button>
    </div>
    ${canSwap ? `<div class="sb-actions">
      <button class="btn ghost${ui.swapMode ? ' on' : ''}" data-action="sb-swapmode" aria-pressed="${ui.swapMode}" title="House rule: replace a blank on the board with the real letter tile">🔁 Swap a blank</button>
      <button class="btn ghost" data-action="sb-swap" ${ui.swaps.length && !hasLetters ? '' : 'disabled'} title="Use this turn only to swap the chosen blanks">Swap only (no word)</button>
    </div>` : ''}
  </section>`;
}

// ── Scores, recent plays, stats ─────────────────────────────────────────────

export function renderScrabbleScoreboard(state: GameState, me: number | null): string {
  const sums = totals(state);
  const turn = state.ended ? -1 : currentPlayer(state);
  const stats = statsFor(state);
  const order = state.players.map((_, i) => i).sort((a, b) => sums[b] - sums[a] || a - b);
  const top = Math.max(1, ...sums);
  return `
  <section class="panel scoreboard">
    <h2>Scores <small>${turnsOf(state).filter((t) => t.kind === 'play' && !t.rejected).length} words played</small></h2>
    <ol class="score-list">${order.map((i) => {
      const p = state.players[i];
      const st = stats[i];
      return `<li class="score-row${me === i ? ' me' : ''}${turn === i ? ' on-turn' : ''}">
        <span class="swatch" style="--c:${p.color}"></span>
        <span class="score-name">${escapeHtml(p.name)}${me === i ? ' <em class="you">You</em>' : ''}${turn === i ? ' <em class="lead">Turn</em>' : ''}</span>
        <span class="score-parts">${st.best ? `best <b>${escapeHtml(st.best.word)}</b> ${st.best.score}` : '<span class="muted">—</span>'}${st.bingos ? ` · ${st.bingos} bingo${st.bingos === 1 ? '' : 's'}` : ''}</span>
        <b class="score-total">${sums[i]}</b>
        <span class="score-bar" aria-hidden="true"><i style="--w:${Math.max(0, Math.min(100, (sums[i] / top) * 100))}%; --c:${p.color}"></i></span>
      </li>`;
    }).join('')}</ol>
  </section>`;
}

/** The last few things that happened, newest first. */
export function renderRecent(state: GameState): string {
  const entries = (state.ledger ?? []).slice(-6).reverse();
  if (!entries.length) return '';
  return `
  <section class="panel sb-recent">
    <h2>Latest</h2>
    <ul class="sb-recent-list">${entries.map((e) => {
      const p = e.player !== undefined ? state.players[e.player] : undefined;
      return `<li>${p ? `<span class="swatch" style="--c:${p.color}"></span><b>${escapeHtml(p.name)}</b> ` : ''}${escapeHtml(e.text ?? '')}</li>`;
    }).join('')}</ul>
    <p class="muted small">The Ledger tab has everything, and can replay it.</p>
  </section>`;
}

export function renderScrabbleStats(state: GameState, me: number | null): string {
  const stats = statsFor(state);
  const sums = totals(state);
  const left = unseenTiles(state);
  const letters = Object.keys(TILE_COUNTS).filter((k) => k !== '?').concat('?');
  const unseen = letters.reduce((n, k) => n + (left[k] ?? 0), 0);
  return `<main class="stats-view">
    <div class="stats-score">${renderScrabbleScoreboard(state, me)}</div>
    <section class="panel">
      <h2>Players</h2>
      <table class="stat-table">
        <thead><tr><th></th><th>Total</th><th>Words</th><th>Average</th><th>Best play</th><th>Bingos</th></tr></thead>
        <tbody>${state.players.map((p, i) => `<tr>
          <td><span class="swatch" style="--c:${p.color}"></span> ${escapeHtml(p.name)}</td>
          <td><b>${sums[i]}</b></td><td>${stats[i].plays}</td><td>${stats[i].plays ? stats[i].average.toFixed(1) : '—'}</td>
          <td>${stats[i].best ? `${escapeHtml(stats[i].best!.word)} (${stats[i].best!.score})` : '—'}</td><td>${stats[i].bingos}</td></tr>`).join('')}</tbody>
      </table>
    </section>
    <section class="panel">
      <h2>Tiles not on the board <small>${unseen} · in the bag or on racks</small></h2>
      <div class="sb-unseen">${letters.map((k) => `<span class="sb-un${(left[k] ?? 0) === 0 ? ' none' : ''}" title="${k === '?' ? 'Blank' : k} · worth ${k === '?' ? 0 : LETTER_VALUES[k]}"><b>${k === '?' ? '␣' : k}</b><i>${left[k] ?? 0}</i></span>`).join('')}</div>
      <p class="muted small">Counts the standard English set of 100 tiles, minus what's on the board.</p>
    </section>
  </main>`;
}

// ── End of the game ─────────────────────────────────────────────────────────

export function renderScrabbleEnd(state: GameState, end: NonNullable<ScrabbleUI['end']>): string {
  return `
  <div class="modal-backdrop" data-action="sb-close-end">
    <div class="modal end-game" role="dialog" aria-modal="true" aria-labelledby="end-title" data-stop>
      <button class="modal-close" data-action="sb-close-end" aria-label="Close">×</button>
      <h2 id="end-title" class="modal-title">End the game?</h2>
      <p class="muted">Type the tiles left on each rack (a <b>?</b> or space for a blank). Their value comes off that player, and goes to whoever went out.</p>
      <div class="sb-racks">${state.players.map((p, i) => `
        <div class="sb-rack">
          <label><span class="swatch" style="--c:${p.color}"></span> <b>${escapeHtml(p.name)}</b></label>
          <input type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="none" data-input="sb-rack" data-player="${i}" value="${escapeHtml(end.racks[i] ?? '')}" aria-label="${escapeHtml(p.name)}’s remaining tiles"/>
          <small class="muted">${rackValue(end.racks[i] ?? '')} pts</small>
          <label class="sb-out"><input type="radio" name="sb-out" value="${i}" data-change="sb-out" ${end.out === i ? 'checked' : ''}/> went out</label>
        </div>`).join('')}
        <label class="sb-out"><input type="radio" name="sb-out" value="none" data-change="sb-out" ${end.out === null ? 'checked' : ''}/> Nobody went out</label>
      </div>
      <p class="muted small">Undo brings the game back if this was a mistake.</p>
      <div class="end-actions">
        <button class="btn ghost-dark" data-action="sb-close-end">Cancel</button>
        <button class="btn danger" data-action="sb-confirm-end">End game</button>
      </div>
    </div>
  </div>`;
}
