import './style.css';
import { LAYOUTS } from './board/layouts';
import {
  adjustHand,
  applyRoll,
  clearHex,
  commit,
  type CostKey,
  COSTS,
  moveRobber,
  newGame,
  placeBuilding,
  removeBuilding,
  type Session,
  setHexNumber,
  setAllowDistanceBreak,
  setHexTerrain,
  spend,
  undo,
  violatesDistance,
} from './engine/actions';
import { applyHexEntry, type EntryFields, entryIsPending, hexEntryText, parseTerrainKey } from './engine/entry';
import { loadSession, saveSession } from './storage';
import type { GameState, LayoutId, Resource, Terrain } from './types';
import { type Mode, renderBoard } from './ui/board';
import {
  renderBank,
  renderDicePad,
  renderHeader,
  renderLog,
  renderMapEditor,
  renderPlayers,
  renderResult,
  renderSetup,
  renderToolbar,
  terrainPreview,
  type UIState,
} from './ui/panels';
import { DEFAULT_NAMES, PLAYER_COLORS } from './ui/theme';

const root = document.querySelector<HTMLDivElement>('#app')!;

let session: Session | null = loadSession();
const setup = { layout: 'base' as LayoutId, count: 4, names: [...DEFAULT_NAMES], colors: [...PLAYER_COLORS] };
const ui: UIState = {
  mode: 'map',
  prevMode: 'build',
  selectedPlayer: 0,
  selectedHex: null,
  result: null,
  rollSeq: 0,
  notice: null,
  entryFields: (localStorage.getItem('roll-ledger/entry-fields') as EntryFields | null) ?? 'both',
  focus: null,
  entryStatus: null,
};
/** Only auto-focus the keyboard entry on devices with a mouse — avoids popping up phone keyboards. */
const finePointer = window.matchMedia('(pointer: fine)').matches;
let freshRoll = false;

if (session) ui.mode = mapComplete(session.state) ? 'build' : 'map';

function selectHex(id: number | null) {
  ui.selectedHex = id;
  ui.entryStatus = null;
  ui.focus = id !== null && finePointer ? entryFocus() : null;
}

/** The box the cursor goes to when arriving on a hex. */
function entryFocus(): 'terrain' | 'number' {
  return ui.entryFields === 'number' ? 'number' : 'terrain';
}

function mapComplete(state: GameState): boolean {
  return state.hexes.every((h) => h.terrain === 'desert' || (h.terrain !== null && h.number !== null));
}

function hexIncomplete(state: GameState, id: number): boolean {
  const h = state.hexes[id];
  return h.terrain === null || (h.terrain !== 'desert' && h.number === null);
}

function nextIncompleteHex(state: GameState, from: number): number | null {
  const n = state.hexes.length;
  for (let k = 1; k <= n; k++) {
    const id = (from + k) % n;
    if (hexIncomplete(state, id)) return id;
  }
  return null;
}

function update(next: GameState) {
  if (!session || next === session.state) return;
  session = commit(session, next);
  saveSession(session);
}

// ── Render ──────────────────────────────────────────────────────────────────

function render() {
  if (!session) {
    root.innerHTML = renderSetup(setup.layout, setup.count, setup.names, setup.colors);
    return;
  }
  const state = session.state;
  const highlight = ui.result && ui.result.roll !== 7 && ui.mode !== 'map' ? ui.result.roll : null;
  root.innerHTML = `
    ${renderHeader(session.history.length > 0)}
    <main class="table ${freshRoll ? 'fresh' : ''} ${ui.mode === 'map' ? 'editing' : ''}">
      <div class="col-board">
        <div class="board-wrap">${renderBoard(state, { mode: ui.mode, selectedHex: ui.mode === 'map' ? ui.selectedHex : null, highlightRoll: highlight })}</div>
        ${renderToolbar(state, ui)}
        ${ui.mode === 'map' ? renderMapEditor(state, ui) : ''}
      </div>
      <div class="col-side">
        ${renderDicePad(ui.result?.roll ?? null)}
        ${renderResult(state, ui)}
        ${renderPlayers(state)}
        ${renderBank(state)}
        ${renderLog(state)}
      </div>
    </main>`;
  freshRoll = false;
  if (ui.focus) {
    const input = root.querySelector<HTMLInputElement>(`#kb-${ui.focus}`);
    input?.focus();
    input?.select();
    ui.focus = null;
  }
}

// ── Setup form ──────────────────────────────────────────────────────────────

function readSetupForm(form: HTMLFormElement) {
  const data = new FormData(form);
  setup.layout = (data.get('layout') as LayoutId) ?? setup.layout;
  const def = LAYOUTS[setup.layout];
  const count = Number(data.get('count') ?? setup.count);
  for (let i = 0; i < setup.count; i++) {
    const name = data.get(`name${i}`);
    const color = data.get(`color${i}`);
    if (typeof name === 'string') setup.names[i] = name;
    if (typeof color === 'string') setup.colors[i] = color;
  }
  setup.count = Math.min(Math.max(count, def.minPlayers), def.maxPlayers);
}

root.addEventListener('change', (e) => {
  const el = e.target as HTMLElement;
  if (el.dataset.change === 'setup') {
    readSetupForm(el.closest('form')!);
    render();
  } else if (el.dataset.change === 'distance' && session) {
    update(setAllowDistanceBreak(session.state, (el as HTMLInputElement).checked));
    ui.notice = null;
    render();
  }
});

root.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target as HTMLFormElement;
  readSetupForm(form);
  const players = Array.from({ length: setup.count }, (_, i) => ({
    name: setup.names[i]?.trim() || DEFAULT_NAMES[i],
    color: setup.colors[i],
  }));
  session = { state: newGame(setup.layout, players), history: [] };
  saveSession(session);
  Object.assign(ui, { mode: 'map', result: null, selectedPlayer: 0, notice: null });
  selectHex(0);
  render();
});

// ── Keyboard map entry: letter ⇥ number ⏎ ⇥ next hex ───────────────────────

function entryInputs() {
  return {
    terrain: root.querySelector<HTMLInputElement>('#kb-terrain')!,
    number: root.querySelector<HTMLInputElement>('#kb-number')!,
  };
}

function setEntryStatus(kind: 'error' | 'saved' | null, html: string) {
  const el = root.querySelector('#kb-status');
  if (!el) return;
  el.className = `kb-status ${kind ?? ''}`;
  el.innerHTML = html;
}

function focusField(el: HTMLInputElement) {
  el.focus();
  el.select();
}

root.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id !== 'kb-terrain') return;
  el.value = el.value.toUpperCase();
  const terrain = parseTerrainKey(el.value);
  root.querySelector('#kb-preview')!.innerHTML = terrainPreview(terrain);
  const { number } = entryInputs();
  number.readOnly = ui.entryFields === 'terrain' || terrain === 'desert';
  number.placeholder = terrain === 'desert' ? '—' : '';
  if (terrain === undefined) setEntryStatus('error', 'Use W wood, B brick, S sheep, G wheat, O ore or D desert.');
  else if (terrain === 'desert') setEntryStatus(null, 'Desert has no number. Press <kbd>Enter</kbd> to save and move on.');
  else setEntryStatus(null, ui.entryFields === 'both'
    ? 'Press <kbd>Enter</kbd> to save and move on, or <kbd>Tab</kbd> to type the number too.'
    : 'Press <kbd>Enter</kbd> to save and move on.');
});

root.addEventListener('focusin', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id === 'kb-terrain' || el.id === 'kb-number') el.select();
});

/** Next hex in row order; in numbers-only mode deserts are skipped. */
function stepHex(state: GameState, from: number, dir: 1 | -1): number {
  const n = state.hexes.length;
  let id = from;
  for (let k = 0; k < n; k++) {
    id = (id + dir + n) % n;
    if (ui.entryFields !== 'number' || state.hexes[id].terrain !== 'desert') return id;
  }
  return from;
}

root.addEventListener('keydown', (e) => {
  const el = e.target as HTMLElement;
  if (!session || ui.selectedHex === null || (el.id !== 'kb-terrain' && el.id !== 'kb-number')) return;
  const inputs = entryInputs();
  const hexId = ui.selectedHex;
  const fields = ui.entryFields;
  const onTerrain = el.id === 'kb-terrain';

  if (e.key === 'Enter') {
    e.preventDefault();
    const r = applyHexEntry(session.state, hexId, inputs.terrain.value, inputs.number.value, fields);
    if (!r.ok) {
      setEntryStatus('error', r.error);
      focusField(inputs[r.field]);
      return;
    }
    const wasComplete = mapComplete(session.state);
    update(r.state);
    // Enter saves and moves straight on to the next hex.
    const next = stepHex(session.state, hexId, 1);
    selectHex(next);
    ui.focus = entryFocus();
    ui.entryStatus = { kind: 'saved', text: `Hex ${hexId + 1} saved ✓` };
    if (!wasComplete && mapComplete(session.state)) ui.notice = 'Map complete. Switch to Build to place settlements.';
    else if (next <= hexId) ui.notice = 'Back to the first hex.';
    render();
  } else if (e.key === 'Tab') {
    e.preventDefault();
    // In letter + number mode, Tab moves between the two boxes first.
    if (fields === 'both' && onTerrain && !e.shiftKey) return focusField(inputs.number);
    if (fields === 'both' && !onTerrain && e.shiftKey) return focusField(inputs.terrain);
    // Leaving this hex: whatever was typed must be saved first.
    if (entryIsPending(session.state, hexId, inputs.terrain.value, inputs.number.value, fields)) {
      setEntryStatus('error', 'Press Enter to save this hex first, or Esc to undo your typing.');
      return;
    }
    const next = stepHex(session.state, hexId, e.shiftKey ? -1 : 1);
    selectHex(next);
    ui.focus = entryFocus();
    if (!e.shiftKey && next <= hexId) {
      ui.notice = mapComplete(session.state) ? 'Map complete. Switch to Build to place settlements.' : 'Back to the first hex.';
    }
    render();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    const saved = hexEntryText(session.state, hexId);
    inputs.terrain.value = saved.terrain;
    inputs.number.value = saved.number;
    inputs.terrain.dispatchEvent(new Event('input', { bubbles: true }));
    setEntryStatus(null, 'Typing undone.');
    focusField(inputs[entryFocus()]);
  }
});

// ── Clicks ──────────────────────────────────────────────────────────────────

root.addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLElement | SVGElement>('[data-action]');
  if (!el || !session) return;
  const d = el.dataset;
  const state = session.state;
  ui.notice = null;

  switch (d.action) {
    case 'undo':
      session = undo(session);
      saveSession(session);
      ui.result = null;
      break;

    case 'new-game':
      if (!confirm('Start a new game? The current board and hands will be cleared.')) return;
      setup.layout = state.layout;
      setup.count = state.players.length;
      state.players.forEach((p, i) => { setup.names[i] = p.name; setup.colors[i] = p.color; });
      session = null;
      saveSession(null);
      ui.result = null;
      break;

    case 'mode':
      ui.mode = d.mode as Mode;
      if (ui.mode === 'map') selectHex(ui.selectedHex ?? nextIncompleteHex(state, -1));
      break;

    case 'select-player':
      ui.selectedPlayer = Number(d.player);
      break;

    case 'hex': {
      const id = Number(d.hex);
      if (ui.mode === 'map') selectHex(id);
      else if (ui.mode === 'robber') {
        update(moveRobber(state, id));
        if (ui.prevMode !== 'robber') ui.mode = ui.prevMode;
        ui.prevMode = 'build';
      }
      break;
    }

    case 'vertex':
      if (ui.mode === 'build') {
        if (!state.buildings[d.key!] && !state.allowDistanceBreak && violatesDistance(state, d.key!)) {
          ui.notice = 'Too close to another building. Tick "Allow distance-rule breaks" to place it anyway.';
        } else update(placeBuilding(state, d.key!, ui.selectedPlayer));
      }
      else if (ui.mode === 'remove') update(removeBuilding(state, d.key!));
      break;

    case 'terrain': {
      if (ui.selectedHex === null) break;
      const terrain = d.terrain === 'clear' ? null : (d.terrain as Terrain);
      update(terrain === null ? clearHex(state, ui.selectedHex) : setHexTerrain(state, ui.selectedHex, terrain));
      if (terrain === 'desert') selectHex(nextIncompleteHex(session.state, ui.selectedHex));
      break;
    }

    case 'number':
      if (ui.selectedHex === null) break;
      update(setHexNumber(state, ui.selectedHex, Number(d.num)));
      selectHex(nextIncompleteHex(session.state, ui.selectedHex));
      if (ui.selectedHex === null) ui.notice = 'Map complete — switch to Build to place settlements.';
      break;

    case 'entry-mode':
      ui.entryFields = d.fields as EntryFields;
      localStorage.setItem('roll-ledger/entry-fields', ui.entryFields);
      ui.entryStatus = null;
      // Numbers-only can't start on a desert.
      if (ui.selectedHex !== null && ui.entryFields === 'number' && state.hexes[ui.selectedHex].terrain === 'desert') {
        ui.selectedHex = stepHex(state, ui.selectedHex, 1);
      }
      ui.focus = finePointer ? entryFocus() : null;
      break;

    case 'close-editor':
      selectHex(null);
      break;

    case 'roll': {
      const roll = Number(d.num);
      const { state: next, result } = applyRoll(state, roll);
      update(next);
      ui.result = result;
      ui.rollSeq++;
      freshRoll = true;
      if (roll === 7) {
        if (ui.mode !== 'robber') ui.prevMode = ui.mode;
        ui.mode = 'robber';
        ui.notice = 'Rolled 7 — tap a hex to move the robber.';
      }
      break;
    }

    case 'adj':
      update(adjustHand(state, Number(d.player), d.res as Resource, Number(d.delta) as 1 | -1));
      break;

    case 'spend': {
      const next = spend(state, Number(d.player), d.cost as CostKey);
      if (next) update(next);
      else ui.notice = `Not enough cards for a ${COSTS[d.cost as CostKey].label.toLowerCase()}.`;
      break;
    }

    default:
      return;
  }
  render();
});

render();
