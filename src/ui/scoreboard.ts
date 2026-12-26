import { leaders, POINTS_TO_WIN, pointsFor } from '../engine/points';
import type { GameState } from '../types';
import { escapeHtml } from './theme';

/** Victory points everyone sees. The game master also gets largest army / longest road pickers. */
export function renderScoreboard(state: GameState, opts: { isGM: boolean; me: number | null }): string {
  const points = pointsFor(state);
  const lead = leaders(points);
  const rows = state.players.map((p, i) => {
    const pt = points[i];
    const won = pt.total >= POINTS_TO_WIN;
    const parts = [
      pt.settlements ? `🏠 ${pt.settlements}` : '',
      pt.cities ? `🏰 ${pt.cities}` : '',
      pt.largestArmy ? '⚔️ army' : '',
      pt.longestRoad ? '🛣️ road' : '',
    ].filter(Boolean);
    return `<li class="score-row${opts.me === i ? ' me' : ''}${won ? ' won' : ''}">
      <span class="swatch" style="--c:${p.color}"></span>
      <span class="score-name">${escapeHtml(p.name)}${opts.me === i ? ' <em class="you">You</em>' : ''}${lead.includes(i) && !won ? ' <em class="lead">Leading</em>' : ''}${won ? ' <em class="lead">Reached 10!</em>' : ''}</span>
      <span class="score-parts">${parts.join(' · ') || '<span class="muted">—</span>'}</span>
      <b class="score-total">${pt.total}</b>
      <span class="score-bar" aria-hidden="true"><i style="--w:${Math.min(100, (pt.total / POINTS_TO_WIN) * 100)}%; --c:${p.color}"></i></span>
    </li>`;
  }).join('');

  const picker = (kind: 'largestArmy' | 'longestRoad', label: string, icon: string) => {
    const holder = state.awards?.[kind] ?? null;
    return `<div class="award-picker">
      <span>${icon} ${label}</span>
      <div class="award-chips">
        ${state.players.map((p, i) => `<button class="chip-mini ${holder === i ? 'on' : ''}" data-action="award" data-kind="${kind}" data-player="${i}" aria-pressed="${holder === i}" title="${holder === i ? 'Tap again to take it away' : `Give to ${escapeHtml(p.name)}`}"><span class="swatch" style="--c:${p.color}"></span>${escapeHtml(p.name)}</button>`).join('')}
      </div>
    </div>`;
  };

  return `
  <section class="panel scoreboard">
    <h2>Points <small>first to ${POINTS_TO_WIN}</small></h2>
    <ol class="score-list">${rows}</ol>
    ${opts.isGM ? `<div class="awards">${picker('largestArmy', 'Largest army', '⚔️')}${picker('longestRoad', 'Longest road', '🛣️')}</div>` : ''}
    <p class="muted note">Settlements 1 · cities 2 · largest army 2 · longest road 2. Victory-point cards stay secret until the end.</p>
  </section>`;
}
