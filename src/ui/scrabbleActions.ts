/** What taps and typing do in a Scrabble game. main.ts forwards anything that starts with `sb-`. */
import {
  boardOf, canRejectLastPlay, currentPlayer, exchangeTiles, finishScrabble, passTurn, playTiles, rackValue, rejectLastPlay,
  skipTurn, swapBlanks,
} from '../engine/scrabble/actions';
import { previewFor, renderPreview, renderScrabbleBoard, activePlayer, newScrabbleUI, type ScrabbleUI } from './scrabble';
import { withSummary } from '../groups/summary';
import type { GameState } from '../types';

export interface ScrabbleContext {
  root: HTMLElement;
  ui: { scrabble?: ScrabbleUI; sbRotation?: number };
  state(): GameState | null;
  /** Commit a changed game (adds ledger entries, saves, shares). */
  update(next: GameState): void;
  render(): void;
  /** Redraw the 3D board, if it's the one showing. */
  redraw3d(): void;
}

const sb = (ctx: ScrabbleContext): ScrabbleUI => (ctx.ui.scrabble ??= newScrabbleUI());

/** Forget the half-typed word (keeps who is playing off, so the turn moves on by itself). */
function reset(ui: ScrabbleUI) {
  ui.r = null;
  ui.c = null;
  ui.typed = '';
  ui.score = '';
  ui.player = null;
  ui.swaps = [];
  ui.swapMode = false;
}

/** Only the letters and `?` count; blanks are written as a `?` before the letter. */
export const cleanTyped = (value: string) => value.toUpperCase().replace(/[^A-Z?*]/g, '').replace(/\*/g, '?').slice(0, 15);

/** Redraw just the board and the preview, so the letters box keeps the keyboard focus. */
export function refresh(ctx: ScrabbleContext) {
  const state = ctx.state();
  if (!state) return;
  const ui = sb(ctx);
  const board = ctx.root.querySelector('.sb-board');
  if (board) board.outerHTML = renderScrabbleBoard(state, { editable: true, ui, rotation: ctx.ui.sbRotation ?? 0 });
  else ctx.redraw3d();
  const preview = ctx.root.querySelector('#sb-preview');
  if (preview) preview.innerHTML = renderPreview(state, ui);
  const play = ctx.root.querySelector<HTMLButtonElement>('#sb-play');
  if (play) play.disabled = !previewFor(state, ui).score;
}

/** Typing in the letters, score or tiles-left boxes. Returns true when the event was one of ours. */
export function handleScrabbleInput(el: HTMLInputElement, ctx: ScrabbleContext): boolean {
  const ui = sb(ctx);
  if (el.id === 'sb-letters') {
    ui.typed = cleanTyped(el.value);
    if (el.value !== ui.typed) el.value = ui.typed;
    refresh(ctx);
    return true;
  }
  if (el.id === 'sb-score') {
    ui.score = el.value.replace(/[^\d-]/g, '').slice(0, 4);
    if (el.value !== ui.score) el.value = ui.score;
    refresh(ctx);
    return true;
  }
  if (el.dataset.input === 'sb-rack' && ui.end) {
    const i = Number(el.dataset.player);
    ui.end.racks[i] = el.value.toUpperCase().replace(/[^A-Z?* ]/g, '').slice(0, 7);
    const pts = el.parentElement?.querySelector('small');
    if (pts) pts.textContent = `${rackValue(ui.end.racks[i])} pts`;
    return true;
  }
  return false;
}

export function handleScrabbleChange(el: HTMLElement, ctx: ScrabbleContext): boolean {
  if (el.dataset.change !== 'sb-out') return false;
  const ui = sb(ctx);
  if (ui.end) ui.end.out = (el as HTMLInputElement).value === 'none' ? null : Number((el as HTMLInputElement).value);
  return true;
}

/** Enter plays the word, Escape clears it. */
export function handleScrabbleKey(e: KeyboardEvent, ctx: ScrabbleContext): boolean {
  const el = e.target as HTMLElement;
  if (el.id !== 'sb-letters' && el.id !== 'sb-score') return false;
  if (e.key === 'Enter') {
    e.preventDefault();
    handleScrabbleAction({ action: 'sb-play' }, ctx);
    return true;
  }
  if (e.key === 'Escape') {
    reset(sb(ctx));
    ctx.render();
    return true;
  }
  return false;
}

/** Returns true when `d.action` was a Scrabble action (handled here). */
export function handleScrabbleAction(d: { [key: string]: string | undefined }, ctx: ScrabbleContext): boolean {
  if (!d.action?.startsWith('sb-')) return false;
  const state = ctx.state();
  if (!state || state.game !== 'scrabble') return true;
  const ui = sb(ctx);
  const who = activePlayer(state, ui);

  switch (d.action) {
    case 'sb-cell': {
      const r = Number(d.r);
      const c = Number(d.c);
      if (ui.swapMode) {
        // Swapping: a tap on a blank picks it (or drops it again); anything else is ignored.
        if (boardOf(state)[r]?.[c]?.blank) {
          ui.swaps = ui.swaps.some((x) => x.r === r && x.c === c) ? ui.swaps.filter((x) => !(x.r === r && x.c === c)) : [...ui.swaps, { r, c }];
          ctx.render();
        }
        return true;
      }
      if (ui.r === r && ui.c === c) ui.dir = ui.dir === 'across' ? 'down' : 'across'; // tap again to turn it
      else {
        ui.r = r;
        ui.c = c;
      }
      ctx.render();
      focusLetters(ctx);
      return true;
    }
    case 'sb-dir':
      ui.dir = ui.dir === 'across' ? 'down' : 'across';
      ctx.render();
      focusLetters(ctx);
      return true;
    case 'sb-blank':
      ui.typed = cleanTyped(`${ui.typed}?`);
      ctx.render();
      focusLetters(ctx);
      return true;
    case 'sb-player':
      ui.player = Number(d.player) === currentPlayer(state) ? null : Number(d.player);
      ctx.render();
      return true;
    case 'sb-clear':
      reset(ui);
      ctx.render();
      return true;
    case 'sb-play': {
      const pv = previewFor(state, ui);
      if (!pv.score) return true;
      const manual = ui.score.trim() === '' ? undefined : Number(ui.score);
      ctx.update(playTiles(state, who, pv.tiles, Number.isFinite(manual) ? manual : undefined, ui.swaps));
      reset(ui);
      ctx.render();
      focusLetters(ctx, true);
      return true;
    }
    case 'sb-swapmode':
      ui.swapMode = !ui.swapMode;
      if (!ui.swapMode) ui.swaps = [];
      ctx.render();
      return true;
    case 'sb-swap':
      if (ui.swaps.length) ctx.update(swapBlanks(state, who, ui.swaps));
      reset(ui);
      ctx.render();
      return true;
    case 'sb-pass':
      ctx.update(passTurn(state, who));
      reset(ui);
      ctx.render();
      return true;
    case 'sb-exchange':
      ctx.update(exchangeTiles(state, who));
      reset(ui);
      ctx.render();
      return true;
    case 'sb-reject':
      if (canRejectLastPlay(state)) ctx.update(rejectLastPlay(state));
      reset(ui);
      ctx.render();
      return true;
    case 'sb-failed':
      ctx.update(skipTurn(state, who, 'lost a turn after a failed challenge'));
      reset(ui);
      ctx.render();
      return true;
    case 'sb-open-end':
      ui.end = { racks: state.players.map(() => ''), out: null };
      ctx.render();
      return true;
    case 'sb-close-end':
      ui.end = null;
      ctx.render();
      return true;
    case 'sb-confirm-end': {
      if (!ui.end) return true;
      const left = ui.end.racks.map(rackValue);
      ctx.update(withSummary(finishScrabble(state, left, ui.end.out)));
      ui.end = null;
      reset(ui);
      ctx.render();
      return true;
    }
  }
  return true;
}

/** On devices with a keyboard, put the cursor in the letters box. Phones keep the keyboard closed until tapped. */
function focusLetters(ctx: ScrabbleContext, always = false) {
  if (!always && !window.matchMedia('(pointer: fine)').matches) return;
  const input = ctx.root.querySelector<HTMLInputElement>('#sb-letters');
  if (!input) return;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}
