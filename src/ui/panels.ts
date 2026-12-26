import { LAYOUTS } from '../board/layouts';
import { canAfford, COSTS, type CostKey } from '../engine/actions';
import { handTotal } from '../engine/bank';
import { type EntryFields, hexEntryText, parseTerrainKey, TERRAIN_HOTKEY } from '../engine/entry';
import { buildBoard } from '../board/geometry';
import type { ProductionResult } from '../engine/production';
import { RESOURCES, TERRAINS, type GameState, type Hand, type LayoutId } from '../types';
import type { Mode } from './board';
import { DEFAULT_NAMES, escapeHtml, pips, PLAYER_COLORS, resIcon, resLabel, TERRAIN_STYLE } from './theme';

export interface UIState {
  mode: Mode;
  /** Mode to return to after moving the robber on a 7. */
  prevMode: Mode;
  selectedPlayer: number;
  selectedHex: number | null;
  result: ProductionResult | null;
  /** Bumped on each roll so the result animation replays. */
  rollSeq: number;
  notice: string | null;
  /** Keyboard map entry: type letters, numbers, or both. */
  entryFields: EntryFields;
  /** Keyboard map entry: which field to focus after the next render. */
  focus: 'terrain' | 'number' | null;
  /** Status line under the keyboard entry fields. */
  entryStatus: { kind: 'error' | 'saved'; text: string } | null;
}

const NUMBERS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];

// ── Setup ──────────────────────────────────────────────────────────────────

export function renderSetup(layout: LayoutId, count: number, names: string[], colors: string[]): string {
  const def = LAYOUTS[layout];
  const rows = Array.from({ length: count }, (_, i) => `
    <label class="player-row" style="--i:${i}">
      <input type="color" name="color${i}" value="${colors[i] ?? PLAYER_COLORS[i]}" aria-label="Player ${i + 1} colour"/>
      <input type="text" name="name${i}" value="${escapeHtml(names[i] ?? DEFAULT_NAMES[i])}" maxlength="16" aria-label="Player ${i + 1} name"/>
    </label>`).join('');

  const countOpts = Array.from({ length: def.maxPlayers - def.minPlayers + 1 }, (_, k) => def.minPlayers + k)
    .map((n) => `<option value="${n}" ${n === count ? 'selected' : ''}>${n} players</option>`).join('');

  return `
  <main class="setup">
    <div class="setup-card">
      <p class="eyebrow">Table companion</p>
      <h1>Roll Ledger</h1>
      <p class="lede">Copy your real board in, call out the dice, and this keeps track of who gets what.</p>
      <form id="setup-form">
        <fieldset class="layout-pick">
          <legend>Board</legend>
          ${(Object.keys(LAYOUTS) as LayoutId[]).map((id) => `
            <label class="radio-tile ${id === layout ? 'on' : ''}">
              <input type="radio" name="layout" value="${id}" ${id === layout ? 'checked' : ''} data-change="setup"/>
              <span class="mini-board">${miniBoard(LAYOUTS[id].rows)}</span>
              <span>${LAYOUTS[id].label}</span>
            </label>`).join('')}
        </fieldset>
        <fieldset>
          <legend>Players</legend>
          <select name="count" data-change="setup">${countOpts}</select>
          <div class="player-rows">${rows}</div>
        </fieldset>
        <button type="submit" class="btn primary big">Lay out the board →</button>
      </form>
    </div>
  </main>`;
}

function miniBoard(rows: number[]): string {
  const max = Math.max(...rows);
  return rows.map((n) => `<i style="--n:${n};--max:${max}">${'⬢'.repeat(n)}</i>`).join('');
}

// ── Main screen ────────────────────────────────────────────────────────────

export function renderHeader(canUndo: boolean): string {
  return `
  <header class="topbar">
    <h1>Roll Ledger</h1>
    <div class="topbar-actions">
      <button class="btn ghost" data-action="undo" ${canUndo ? '' : 'disabled'} title="Undo last action">↶ Undo</button>
      <button class="btn ghost" data-action="new-game">New game</button>
    </div>
  </header>`;
}

export function renderToolbar(state: GameState, ui: UIState): string {
  const modes: [Mode, string, string][] = [
    ['map', 'Edit map', 'Tap a hex to set its terrain and number'],
    ['build', 'Build', 'Tap a corner: empty → settlement, settlement → city'],
    ['remove', 'Remove', 'Tap a building: city → settlement → gone'],
    ['robber', 'Robber', 'Tap a hex to move the robber'],
  ];
  const hint = modes.find(([m]) => m === ui.mode)![2];
  const chips = ui.mode === 'build'
    ? `<div class="player-chips" role="radiogroup" aria-label="Building for">
        ${state.players.map((p, i) => `
          <button class="chip ${i === ui.selectedPlayer ? 'on' : ''}" data-action="select-player" data-player="${i}" role="radio" aria-checked="${i === ui.selectedPlayer}">
            <span class="swatch" style="--c:${p.color}"></span>${escapeHtml(p.name)}
          </button>`).join('')}
      </div>
      <label class="rule-toggle">
        <input type="checkbox" data-change="distance" ${state.allowDistanceBreak ? 'checked' : ''}/>
        Allow distance-rule breaks <span>(to match a placement already on the real board)</span>
      </label>`
    : '';
  return `
  <nav class="toolbar">
    <div class="modes" role="tablist">
      ${modes.map(([m, label]) => `<button class="mode ${m === ui.mode ? 'on' : ''}" data-action="mode" data-mode="${m}" role="tab" aria-selected="${m === ui.mode}">${label}</button>`).join('')}
    </div>
    ${chips}
    <p class="hint">${ui.notice ? `<strong>${escapeHtml(ui.notice)}</strong>` : hint}</p>
  </nav>`;
}

export function renderMapEditor(state: GameState, ui: UIState): string {
  const def = LAYOUTS[state.layout];
  const terrainUsed = Object.fromEntries(TERRAINS.map((t) => [t, state.hexes.filter((h) => h.terrain === t).length]));
  const numberUsed: Record<number, number> = {};
  for (const h of state.hexes) if (h.number) numberUsed[h.number] = (numberUsed[h.number] ?? 0) + 1;
  const setCount = state.hexes.filter((h) => h.terrain !== null && (h.terrain === 'desert' || h.number !== null)).length;

  const progress = `<p class="map-progress"><b>${setCount}</b> / ${state.hexes.length} hexes complete</p>`;

  if (ui.selectedHex === null) {
    return `<section class="panel editor">${progress}<p class="muted">Tap any hex on the board to set it, then type its letter, Tab, number, Enter. Enter saves and moves on to the next hex, row by row.</p></section>`;
  }
  const hex = state.hexes[ui.selectedHex];
  const terrainBtns = TERRAINS.map((t) => {
    const used = terrainUsed[t];
    const max = def.terrainCounts[t];
    return `<button class="terrain-btn ${hex.terrain === t ? 'on' : ''} ${used >= max && hex.terrain !== t ? 'full' : ''}"
      data-action="terrain" data-terrain="${t}" style="--c:${TERRAIN_STYLE[t].fill}">
      <kbd class="hk">${TERRAIN_HOTKEY[t]}</kbd>
      <span class="ticon">${TERRAIN_STYLE[t].icon}</span>${TERRAIN_STYLE[t].label}<small>${used}/${max}</small>
    </button>`;
  }).join('');
  const numberBtns = hex.terrain !== 'desert'
    ? `<div class="number-grid">
        ${NUMBERS.map((n) => {
          const used = numberUsed[n] ?? 0;
          const max = def.numberCounts[n];
          return `<button class="num-btn ${hex.number === n ? 'on' : ''} ${n === 6 || n === 8 ? 'hot' : ''} ${used >= max && hex.number !== n ? 'full' : ''}" data-action="number" data-num="${n}">
            ${n}<span class="dots">${'•'.repeat(pips(n))}</span>
          </button>`;
        }).join('')}
      </div>`
    : '';
  const geo = buildBoard(state.layout).hexes[ui.selectedHex];
  return `
  <section class="panel editor">
    <div class="editor-head">
      <h2>Hex ${ui.selectedHex + 1}</h2>
      <span class="map-progress">row ${geo.row + 1}, #${geo.col + 1}</span>
      ${progress}
      <button class="btn ghost small" data-action="close-editor" aria-label="Close editor">Done</button>
    </div>
    ${renderKeyboardEntry(state, ui)}
    <div class="terrain-grid">${terrainBtns}<button class="terrain-btn clear" data-action="terrain" data-terrain="clear">Clear</button></div>
    ${numberBtns}
  </section>`;
}

export const ENTRY_HELP: Record<EntryFields, string> = {
  both: 'Letter <kbd>Tab</kbd> number <kbd>Enter</kbd> saves and moves to the next hex. Either box can be left blank.',
  terrain: 'Letter <kbd>Enter</kbd> saves and moves to the next hex. <kbd>Tab</kbd> skips a hex.',
  number: 'Number <kbd>Enter</kbd> saves and moves to the next hex. <kbd>Tab</kbd> skips a hex. Deserts are skipped.',
};

function renderKeyboardEntry(state: GameState, ui: UIState): string {
  const id = ui.selectedHex!;
  const text = hexEntryText(state, id);
  const terrain = parseTerrainKey(text.terrain) ?? null;
  const status = ui.entryStatus;
  const f = ui.entryFields;
  const modes: [EntryFields, string][] = [['both', 'Letter + number'], ['terrain', 'Letters only'], ['number', 'Numbers only']];
  const terrainOff = f === 'number';
  const numberOff = f === 'terrain' || terrain === 'desert';
  return `
  <div class="kb-entry">
    <div class="kb-modes" role="radiogroup" aria-label="What to type">
      ${modes.map(([m, label]) => `<button class="${m === f ? 'on' : ''}" data-action="entry-mode" data-fields="${m}" role="radio" aria-checked="${m === f}">${label}</button>`).join('')}
    </div>
    <label class="kb-field ${terrainOff ? 'off' : ''}">
      <span>Letter</span>
      <input id="kb-terrain" value="${text.terrain}" maxlength="1" autocomplete="off" autocapitalize="characters" spellcheck="false" ${terrainOff ? 'readonly tabindex="-1"' : ''} aria-describedby="kb-status"/>
    </label>
    <span class="kb-preview" id="kb-preview">${terrainPreview(terrain)}</span>
    <label class="kb-field ${f === 'terrain' ? 'off' : ''}">
      <span>Number</span>
      <input id="kb-number" value="${text.number}" maxlength="2" inputmode="numeric" autocomplete="off" ${numberOff ? `readonly tabindex="-1" ${terrain === 'desert' ? 'placeholder="—"' : ''}` : ''} aria-describedby="kb-status"/>
    </label>
    <p id="kb-status" class="kb-status ${status?.kind ?? ''}" role="status">${status ? escapeHtml(status.text) : ENTRY_HELP[f]}</p>
  </div>`;
}

export function terrainPreview(t: ReturnType<typeof parseTerrainKey>): string {
  if (t === undefined) return '<span class="bad">?</span>';
  if (t === null) return '<span class="muted">W B S G O D</span>';
  return `<i style="--c:${TERRAIN_STYLE[t].fill}"></i>${TERRAIN_STYLE[t].icon} ${TERRAIN_STYLE[t].label}`;
}

export function renderDicePad(lastRoll: number | null): string {
  const nums = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  return `
  <section class="panel dice">
    <h2>What did they roll?</h2>
    <div class="dice-pad">
      ${nums.map((n) => `<button class="die ${n === 6 || n === 8 ? 'hot' : ''} ${n === 7 ? 'seven' : ''} ${n === lastRoll ? 'last' : ''}" data-action="roll" data-num="${n}">
        <span>${n}</span><i>${n === 7 ? 'robber' : '•'.repeat(pips(n))}</i>
      </button>`).join('')}
    </div>
  </section>`;
}

function handChips(hand: Hand, sign = '+'): string {
  return RESOURCES.filter((r) => hand[r] > 0)
    .map((r) => `<span class="res-chip r-${r}">${sign}${hand[r]} ${resIcon(r)} <em>${resLabel(r)}</em></span>`).join('');
}

export function renderResult(state: GameState, ui: UIState): string {
  const r = ui.result;
  if (!r) return '';
  if (r.roll === 7) {
    return `<section class="panel result seven" data-seq="${ui.rollSeq}">
      <div class="result-roll">7</div>
      <div class="result-body">
        <h3>No production.</h3>
        <p>Players holding more than 7 cards discard half. Tap a hex to move the robber, then use the − / + buttons below to discard and steal.</p>
      </div>
    </section>`;
  }
  const rows = state.players.map((p, i) => {
    const got = handTotal(r.paid[i]);
    return `<li class="payout ${got ? '' : 'none'}" style="--i:${i}">
      <span class="swatch" style="--c:${p.color}"></span>
      <b>${escapeHtml(p.name)}</b>
      <span class="chips">${got ? handChips(r.paid[i]) : '<span class="muted">nothing</span>'}</span>
    </li>`;
  }).join('');
  const shortages = r.shortages.map((s) => {
    const who = s.recipients.map((i) => escapeHtml(state.players[i].name)).join(', ');
    return `<p class="warn">Bank short on ${resIcon(s.resource)} ${resLabel(s.resource)}: owed ${s.owed}, bank had ${s.available} → ${
      s.outcome === 'nobody' ? `nobody gets it (${who})` : `${who} takes the last ${s.available}`}.</p>`;
  }).join('');
  const blocked = state.players.flatMap((p, i) => handTotal(r.blocked[i]) ? [`${escapeHtml(p.name)} ${handChips(r.blocked[i], '−')}`] : []);
  const anything = r.paid.some((h) => handTotal(h) > 0);
  return `
  <section class="panel result" data-seq="${ui.rollSeq}">
    <div class="result-roll ${r.roll === 6 || r.roll === 8 ? 'hot' : ''}">${r.roll}</div>
    <div class="result-body">
      ${anything ? '' : '<h3>Nobody collects.</h3>'}
      <ul class="payouts">${rows}</ul>
      ${shortages}
      ${blocked.length ? `<p class="blocked">🥷 Robber blocked: ${blocked.join(' · ')}</p>` : ''}
    </div>
  </section>`;
}

export function renderPlayers(state: GameState): string {
  const costKeys = Object.keys(COSTS) as CostKey[];
  return `
  <section class="panel players">
    <h2>Hands</h2>
    <div class="player-cards">
      ${state.players.map((p, i) => `
        <article class="pcard" style="--c:${p.color}">
          <header><span class="swatch" style="--c:${p.color}"></span><b>${escapeHtml(p.name)}</b><span class="total" title="Cards in hand">${handTotal(p.hand)}</span></header>
          <div class="hand">
            ${RESOURCES.map((r) => `
              <div class="hand-cell r-${r}">
                <button class="adj" data-action="adj" data-player="${i}" data-res="${r}" data-delta="-1" ${p.hand[r] ? '' : 'disabled'} aria-label="${escapeHtml(p.name)} −1 ${r}">−</button>
                <span class="count"><i>${resIcon(r)}</i>${p.hand[r]}</span>
                <button class="adj" data-action="adj" data-player="${i}" data-res="${r}" data-delta="1" ${state.bank[r] ? '' : 'disabled'} aria-label="${escapeHtml(p.name)} +1 ${r}">+</button>
              </div>`).join('')}
          </div>
          <div class="spend">
            ${costKeys.map((k) => `<button class="btn tiny" data-action="spend" data-player="${i}" data-cost="${k}" ${canAfford(p.hand, COSTS[k].cost) ? '' : 'disabled'}>${COSTS[k].label}</button>`).join('')}
          </div>
        </article>`).join('')}
    </div>
  </section>`;
}

export function renderBank(state: GameState): string {
  const max = LAYOUTS[state.layout].bankPerResource;
  return `
  <section class="panel bank">
    <h2>Bank</h2>
    <div class="bank-row">
      ${RESOURCES.map((r) => `<div class="bank-cell r-${r} ${state.bank[r] <= 3 ? 'low' : ''}">
        <span>${resIcon(r)}</span><b>${state.bank[r]}</b><span class="meter" role="meter" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${state.bank[r]}" aria-label="${resLabel(r)} in bank"><i style="--w:${(state.bank[r] / max) * 100}%"></i></span>
      </div>`).join('')}
    </div>
  </section>`;
}

export function renderLog(state: GameState): string {
  if (state.rollLog.length === 0) return '';
  const freq: Record<number, number> = {};
  for (const e of state.rollLog) freq[e.roll] = (freq[e.roll] ?? 0) + 1;
  const maxF = Math.max(...Object.values(freq));
  const hist = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `
    <div class="bar" title="${n}: rolled ${freq[n] ?? 0}×"><i style="--h:${((freq[n] ?? 0) / maxF) * 100}%"></i><span>${n}</span></div>`).join('');
  const items = state.rollLog.slice(0, 30).map((e) => {
    const parts = e.paid.flatMap((h, i) => handTotal(h) ? [`<span class="who" style="--c:${state.players[i]?.color}">${escapeHtml(state.players[i]?.name ?? '?')}</span> ${handChips(h)}`] : []);
    return `<li><b class="${e.roll === 6 || e.roll === 8 ? 'hot' : ''}">${e.roll}</b> ${parts.length ? parts.join(' ') : '<span class="muted">—</span>'}${e.shortages.length ? ' <span class="warn-inline">bank short</span>' : ''}</li>`;
  }).join('');
  return `
  <section class="panel log">
    <h2>Rolls <small>${state.rollLog.length}</small></h2>
    <div class="hist">${hist}</div>
    <ol class="log-list">${items}</ol>
  </section>`;
}
