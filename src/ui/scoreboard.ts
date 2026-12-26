import { featureOn } from '../engine/actions';
import { harborAccess } from '../engine/harbors';
import { leaders, POINTS_TO_WIN, pointsFor } from '../engine/points';
import { LONGEST_ROAD_MIN, roadLengths, suggestedLongestRoad } from '../engine/roads';
import type { GameState, HarborKind } from '../types';
import { harborLabel } from './board';
import { escapeHtml, TERRAIN_STYLE } from './theme';

/** Small harbor chips: "3:1" or a resource icon. */
export function harborBadges(kinds: HarborKind[]): string {
  return kinds.map((k) => `<span class="harbor-badge${k === 'any' ? ' any' : ''}" title="Harbor ${harborLabel(k)}" ${k === 'any' ? '' : `style="--h:${TERRAIN_STYLE[k].fill}"`}>${k === 'any' ? '3:1' : TERRAIN_STYLE[k].icon}</span>`).join('');
}

/** Victory points everyone sees. The game master also gets largest army / longest road pickers. */
export function renderScoreboard(state: GameState, opts: { isGM: boolean; me: number | null }): string {
  const points = pointsFor(state);
  const lead = leaders(points);
  const showRoads = featureOn(state, 'roads');
  const showHarbors = featureOn(state, 'harbors');
  const lengths = showRoads ? roadLengths(state) : [];
  const suggested = showRoads ? suggestedLongestRoad(state, lengths) : null;
  const access = showHarbors ? harborAccess(state) : [];
  // Highest score first; ties keep seating order.
  const order = state.players.map((_, i) => i).sort((x, y) => points[y].total - points[x].total || x - y);
  const rows = order.map((i) => {
    const p = state.players[i];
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
      <span class="score-parts">${parts.join(' · ') || '<span class="muted">—</span>'}${showRoads && lengths[i] ? `<span class="road-len" title="Longest unbroken road">🛣️ ${lengths[i]} long</span>` : ''}${showHarbors && access[i]?.length ? `<span class="harbor-list">${harborBadges(access[i])}</span>` : ''}</span>
      <b class="score-total">${pt.total}</b>
      <span class="score-bar" aria-hidden="true"><i style="--w:${Math.min(100, (pt.total / POINTS_TO_WIN) * 100)}%; --c:${p.color}"></i></span>
    </li>`;
  });

  const picker = (kind: 'largestArmy' | 'longestRoad', label: string, icon: string) => {
    const holder = state.awards?.[kind] ?? null;
    const hint = kind === 'longestRoad' && showRoads
      ? suggested === null
        ? `<small class="award-hint">Nobody has ${LONGEST_ROAD_MIN} in a row yet</small>`
        : holder === suggested
          ? `<small class="award-hint ok">Matches the board ✓</small>`
          : `<small class="award-hint">Board suggests ${escapeHtml(state.players[suggested].name)}</small>`
      : '';
    return `<div class="award-picker">
      <span>${icon} ${label} ${hint}</span>
      <div class="award-chips">
        ${state.players.map((p, i) => {
          const isSuggested = kind === 'longestRoad' && suggested === i;
          return `<button class="chip-mini ${holder === i ? 'on' : ''}${isSuggested ? ' suggested' : ''}" data-action="award" data-kind="${kind}" data-player="${i}" aria-pressed="${holder === i}" title="${holder === i ? 'Tap again to take it away' : `Give to ${escapeHtml(p.name)}`}${isSuggested ? ` (suggested: ${lengths[i]} roads)` : ''}"><span class="swatch" style="--c:${p.color}"></span>${escapeHtml(p.name)}${isSuggested ? ` <b class="sugg">★ ${lengths[i]}</b>` : ''}</button>`;
        }).join('')}
      </div>
    </div>`;
  };

  return `
  <section class="panel scoreboard">
    <h2>Points <small>first to ${POINTS_TO_WIN}</small></h2>
    <ol class="score-list">${rows.join('')}</ol>
    ${opts.isGM ? `<div class="awards">${picker('largestArmy', 'Largest army', '⚔️')}${picker('longestRoad', 'Longest road', '🛣️')}</div>` : ''}
    <p class="muted note">Settlements 1 · cities 2 · largest army 2 · longest road 2. Victory-point cards stay secret until the end.</p>
  </section>`;
}
