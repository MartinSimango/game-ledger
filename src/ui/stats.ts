import { featureOn } from '../engine/actions';
import { harborAccess } from '../engine/harbors';
import { harborBadges } from './scoreboard';
import { playerOutlooks, rollCounts, rollProbability, ROLLS, yieldsByRoll } from '../engine/stats';
import { RESOURCES, type GameState, type Hand } from '../types';
import { renderScoreboard } from './scoreboard';
import { escapeHtml, pips, resLabel } from './theme';

export function renderStats(state: GameState, me: number | null = null): string {
  return `<main class="stats-view">
    <div class="stats-score">${renderScoreboard(state, { isGM: false, me })}</div>
    ${renderRollFrequency(state)}${renderYields(state, me)}
  </main>`;
}

/** A tidy axis maximum and step for small counts (1, 2, 5, 10, …). */
function niceScale(max: number): { top: number; step: number } {
  const raw = Math.max(1, max) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const niceStep = Math.max(1, step);
  return { top: Math.max(niceStep, Math.ceil(max / niceStep) * niceStep), step: niceStep };
}

function times(n: number): string {
  return `${n}×`;
}

function renderRollFrequency(state: GameState): string {
  const { counts, total, mostRolled } = rollCounts(state.rollLog);
  const expected = (n: number) => rollProbability(n) * total;

  const tiles = `
    <div class="stat-tiles">
      <div class="stat-tile"><span>Rolls so far</span><b>${total}</b></div>
      <div class="stat-tile"><span>Most rolled</span><b>${mostRolled.length ? mostRolled.join(' & ') : '—'}</b>
        <small>${mostRolled.length ? `${times(counts[mostRolled[0]])} each · expected ${expected(mostRolled[0]).toFixed(1)}×` : 'no rolls yet'}</small></div>
      <div class="stat-tile"><span>Sevens</span><b>${counts[7]}</b><small>expected ${expected(7).toFixed(1)}×</small></div>
    </div>`;

  if (total === 0) {
    return `<section class="panel stat-panel">
      <h2>Most rolled numbers</h2>${tiles}
      <p class="muted empty">No rolls yet. Tap the numbers on the Table tab as the dice are rolled and they'll show up here.</p>
    </section>`;
  }

  const { top, step } = niceScale(Math.max(...ROLLS.map((n) => Math.max(counts[n], expected(n)))));
  const grid = Array.from({ length: top / step + 1 }, (_, i) => i * step)
    .map((v) => `<div class="grid-line" style="--y:${(v / top) * 100}%"><span>${v}</span></div>`).join('');
  const bars = ROLLS.map((n) => {
    const c = counts[n];
    const e = expected(n);
    const pct = total ? Math.round((c / total) * 100) : 0;
    const top1 = mostRolled.includes(n);
    const tip = `${n}: rolled ${times(c)} (${pct}%), expected ${e.toFixed(1)}×`;
    return `<div class="col${top1 ? ' top' : ''}" tabindex="0" data-tip="${tip}" aria-label="${tip}">
      <div class="plot">
        <i class="bar" style="--h:${(c / top) * 100}%"></i>
        <i class="expected" style="--e:${(e / top) * 100}%"></i>
        ${top1 ? `<span class="bar-label" style="--h:${(c / top) * 100}%">${c}</span>` : ''}
      </div>
      <span class="x ${n === 6 || n === 8 ? 'hot' : ''}">${n}</span>
    </div>`;
  }).join('');

  return `
  <section class="panel stat-panel">
    <h2>Most rolled numbers</h2>
    ${tiles}
    <div class="freq-chart" role="img" aria-label="How often each number has been rolled compared with what two dice should average">
      <div class="grid">${grid}</div>
      <div class="cols">${bars}</div>
    </div>
    <div class="legend">
      <span><i class="key-bar"></i>Times rolled</span>
      <span><i class="key-expected"></i>Expected after ${total} ${total === 1 ? 'roll' : 'rolls'} with fair dice</span>
    </div>
  </section>`;
}

function breakdown(hand: Hand, digits = 0): string {
  const parts = RESOURCES.filter((r) => hand[r] > 0.0001).map((r) => `${hand[r].toFixed(digits)} ${resLabel(r).toLowerCase()}`);
  return parts.length ? parts.join(', ') : 'nothing';
}

function renderYields(state: GameState, me: number | null): string {
  const yields = yieldsByRoll(state);
  const outlooks = playerOutlooks(state, yields);
  const hasBuildings = Object.keys(state.buildings).length > 0;
  const max = Math.max(1, ...yields.flatMap((y) => y.totals));
  const allMax = Math.max(0, ...yields.map((y) => y.all));
  const bestForTable = allMax > 0 ? yields.filter((y) => y.all === allMax).map((y) => y.roll) : [];

  const showHarbors = featureOn(state, 'harbors');
  const access = showHarbors ? harborAccess(state) : [];
  const head = yields.map((y) => `<th scope="col" class="${y.roll === 6 || y.roll === 8 ? 'hot' : ''}">${y.roll}<small>${'•'.repeat(pips(y.roll))}</small></th>`).join('');

  const rows = state.players.map((p, i) => {
    const o = outlooks[i];
    const cells = yields.map((y) => {
      const v = y.totals[i];
      if (v === 0) return `<td class="cell zero" aria-label="${escapeHtml(p.name)} on ${y.roll}: nothing">·</td>`;
      const tip = `${p.name} on ${y.roll}: ${breakdown(y.paid[i])}`;
      return `<td class="cell${o.bestRolls.includes(y.roll) ? ' best' : ''}" style="--a:${(v / max).toFixed(3)}" tabindex="0" data-tip="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}">${v}</td>`;
    }).join('');
    const perRollTip = `${p.name} averages ${breakdown(o.expectedByResource, 2)} per roll`;
    return `<tr class="${i === me ? 'me' : ''}">
      <th scope="row"><span class="swatch" style="--c:${p.color}"></span>${escapeHtml(p.name)}${i === me ? ' <em class="you">You</em>' : ''}</th>
      ${cells}
      <td class="best-roll">${o.bestRolls.length ? `<b>${o.bestRolls.join(' or ')}</b> <small>${o.bestCards} ${o.bestCards === 1 ? 'card' : 'cards'}</small>` : '<span class="muted">—</span>'}</td>
      <td class="per-roll" tabindex="0" data-tip="${escapeHtml(perRollTip)}" aria-label="${escapeHtml(perRollTip)}">${o.expectedPerRoll.toFixed(2)}</td>
      ${showHarbors ? `<td class="harbors-cell">${harborBadges(access[i] ?? []) || '<span class="muted">—</span>'}</td>` : ''}
    </tr>`;
  }).join('');

  const foot = yields.map((y) => `<td class="${bestForTable.includes(y.roll) ? 'best-all' : ''}">${y.all || '·'}</td>`).join('');

  const robbed = state.robberHex !== null && state.hexes[state.robberHex]?.number != null
    ? `<p class="muted note">The robber is on ${[8, 11].includes(state.hexes[state.robberHex].number!) ? 'an' : 'a'} ${state.hexes[state.robberHex].number} hex, so that hex is left out until it moves.</p>`
    : '';

  return `
  <section class="panel stat-panel">
    <h2>Who gains on each roll</h2>
    ${hasBuildings ? `
      <p class="stat-lede">${bestForTable.length
        ? `Best number for the table right now: <b>${bestForTable.join(' or ')}</b> (${allMax} cards in total). Darker cells pay more; each player's best number is outlined.`
        : 'No number pays anyone yet.'}</p>
      <div class="yield-scroll">
        <table class="yield-table">
          <thead><tr><th scope="col">Player</th>${head}<th scope="col">Best roll</th><th scope="col" title="Average cards per dice roll, counting 7s as nothing">Per roll</th>${showHarbors ? '<th scope="col" title="Harbors this player\'s settlements and cities touch">Harbors</th>' : ''}</tr></thead>
          <tbody>${rows}</tbody>
          <tfoot><tr><th scope="row">Everyone</th>${foot}<td></td><td></td>${showHarbors ? '<td></td>' : ''}</tr></tfoot>
        </table>
      </div>
      <p class="muted note">Cards each player would collect on each number with the board as it is now. "Per roll" is the average number of cards per dice roll, 7s included.</p>
      ${robbed}`
    : '<p class="muted empty">Place settlements on the Table tab to see who gains from each number.</p>'}
  </section>`;
}
