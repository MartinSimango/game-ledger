import { leaders, pointsFor } from '../engine/points';
import type { GameState } from '../types';
import { escapeHtml } from './theme';

/** Who to suggest as winner: the single points leader, or nobody on a tie. */
export function suggestedWinner(state: GameState): number | null {
  const lead = leaders(pointsFor(state));
  return lead.length === 1 ? lead[0] : null;
}

/** Confirmation before ending the game, with the winner to record. */
export function renderEndGameConfirm(state: GameState, winner: number | null): string {
  const points = pointsFor(state);
  const order = state.players.map((_, i) => i).sort((a, b) => points[b].total - points[a].total || a - b);
  const option = (value: string, checked: boolean, label: string) =>
    `<label class="end-pick${checked ? ' on' : ''}"><input type="radio" name="end-winner" value="${value}" data-change="end-winner" ${checked ? 'checked' : ''}/> ${label}</label>`;
  return `
  <div class="modal-backdrop" data-action="close-end-game">
    <div class="modal end-game" role="dialog" aria-modal="true" aria-labelledby="end-title" data-stop>
      <button class="modal-close" data-action="close-end-game" aria-label="Close">×</button>
      <h2 id="end-title" class="modal-title">End the game?</h2>
      <p class="muted">Play stops for everyone and the final standings are shown. Undo brings the game back if this was a mistake.</p>
      <fieldset class="end-picks">
        <legend>Winner</legend>
        ${order.map((i) => option(String(i), winner === i,
          `<span class="swatch" style="--c:${state.players[i].color}"></span><b>${escapeHtml(state.players[i].name)}</b> <span class="muted">${points[i].total} ${points[i].total === 1 ? 'point' : 'points'}</span>`)).join('')}
        ${option('none', winner === null, '<span class="no-winner">No winner</span>')}
      </fieldset>
      <p class="muted small">Points here count only what's on the board. If someone revealed victory-point cards, pick them.</p>
      <div class="end-actions">
        <button class="btn ghost-dark" data-action="close-end-game">Cancel</button>
        <button class="btn danger" data-action="confirm-end-game">End game</button>
      </div>
    </div>
  </div>`;
}

/** Shown to everyone once the game has ended. */
export function renderGameOver(state: GameState, canEdit: boolean, archived = false): string {
  const w = state.ended?.winner ?? null;
  const winner = w !== null ? state.players[w] : undefined;
  const when = state.ended ? new Date(state.ended.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
  return `
  <section class="panel game-over">
    <p class="eyebrow">Game over · ${escapeHtml(when)}</p>
    <h2 class="game-over-title">${winner ? `👑 <span class="swatch" style="--c:${winner.color}"></span>${escapeHtml(winner.name)} wins!` : 'The game has ended'}</h2>
    <p class="muted">${archived ? 'A finished game from your history: it can be looked at and replayed in the Ledger, never changed.' : canEdit ? 'This game is over and can’t be changed. The Ledger has all of it, and replays it. Start a New game when you’re ready.' : 'Thanks for playing. The ledger has the whole game, ready to replay.'}</p>
  </section>`;
}
