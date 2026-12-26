import { computeProduction, handTotal } from '../engine/production';
import { RESOURCES, type GameState } from '../types';
import { escapeHtml, resIcon } from './theme';

/** A typed roll, or null while it's not a whole number from 2 to 12. */
export function parseRoll(text: string): number | null {
  if (!/^\d{1,2}$/.test(text.trim())) return null;
  const n = Number(text);
  return n >= 2 && n <= 12 ? n : null;
}

/** Keyboard roll entry: opens when the game master starts typing a number. */
export function renderRollEntry(value: string, state: GameState): string {
  return `
  <div class="modal-backdrop" data-action="close-roll-entry">
    <div class="modal roll-entry" role="dialog" aria-modal="true" aria-labelledby="roll-entry-title" data-stop>
      <button class="modal-close" data-action="close-roll-entry" aria-label="Close">×</button>
      <h2 id="roll-entry-title" class="modal-title">What was rolled?</h2>
      <input id="roll-entry" class="roll-entry-input" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" value="${escapeHtml(value)}" aria-describedby="roll-preview"/>
      <div id="roll-preview" class="roll-preview" aria-live="polite">${renderRollPreview(value, state)}</div>
      <p class="roll-entry-keys"><kbd>Enter</kbd> pays out · <kbd>Esc</kbd> cancels</p>
    </div>
  </div>`;
}

/** Who would collect what for the number typed so far. */
export function renderRollPreview(value: string, state: GameState, error = false): string {
  const roll = parseRoll(value);
  if (roll === null) {
    return value.trim() === '' || (value === '1' && !error)
      ? '<p class="muted">Type a number from 2 to 12.</p>'
      : '<p class="roll-error" role="alert">Rolls go from 2 to 12.</p>';
  }
  if (roll === 7) return '<p class="roll-seven">🦹 Robber! Nobody collects. You\'ll move the robber next.</p>';
  const { paid, blocked } = computeProduction(state, roll);
  const rows = state.players.map((p, i) => {
    const cards = RESOURCES.flatMap((r) => (paid[i][r] ? [`${resIcon(r)}×${paid[i][r]}`] : [])).join(' ');
    return cards ? `<li><span class="swatch" style="--c:${p.color}"></span><b>${escapeHtml(p.name)}</b> <span>${cards}</span></li>` : '';
  }).join('');
  const robbed = blocked.some((h) => handTotal(h) > 0) ? '<p class="muted small">The robber blocks some of this.</p>' : '';
  return rows ? `<ul class="preview-list">${rows}</ul>${robbed}` : `<p class="muted">Nobody collects on a ${roll}.</p>${robbed}`;
}
