import './style.css';
import { normalizeDegrees } from './board/geometry';
import { LAYOUTS } from './board/layouts';
import {
  applyRoll,
  clearHex,
  commit,
  moveRobber,
  newGame,
  placeBuilding,
  removeBuilding,
  type Session,
  setHexNumber,
  setAllowDistanceBreak,
  setHexTerrain,
  undo,
  violatesDistance,
} from './engine/actions';
import { emptyHand, type ProductionResult } from './engine/production';
import { applyHexEntry, type EntryFields, entryIsPending, hexEntryText, parseTerrainKey } from './engine/entry';
import { loadBackup, loadSession, saveBackup, saveSession } from './storage';
import { pushSession, startSync, type SyncStatus } from './sync';
import type { GameState, LayoutId, RollEntry, Terrain } from './types';
import { type BoardView, type Mode, renderBoard } from './ui/board';
import {
  renderDicePad,
  renderHeader,
  renderLog,
  renderMapEditor,
  renderResult,
  renderSetup,
  renderSyncStatus,
  renderBackupBanner,
  renderToolbar,
  terrainPreview,
  type UIState,
} from './ui/panels';
import { renderStats } from './ui/stats';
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
  backup: null,
  view: 'table',
  rotation: loadRotation(),
  entryFields: ((localStorage.getItem('settlers-counter/entry-fields') ?? localStorage.getItem('roll-ledger/entry-fields')) as EntryFields | null) ?? 'both',
  focus: null,
  entryStatus: null,
};
/** Only auto-focus the keyboard entry on devices with a mouse — avoids popping up phone keyboards. */
const finePointer = window.matchMedia('(pointer: fine)').matches;
let freshRoll = false;
/** Degrees the board just turned by, so it animates from its old angle once. */
let spin: number | null = null;

const ROTATE_STEP = 15;

/** Rotation in degrees. Older versions stored 60° steps (0–5) under another key. */
function loadRotation(): number {
  const deg = localStorage.getItem('settlers-counter/rotation-deg');
  if (deg !== null) return normalizeDegrees(Number(deg));
  return normalizeDegrees((Number(localStorage.getItem('settlers-counter/rotation')) || 0) * 60);
}

function setRotation(degrees: number) {
  const next = normalizeDegrees(degrees);
  let delta = next - ui.rotation;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  if (!delta) return false;
  ui.rotation = next;
  spin = delta;
  localStorage.setItem('settlers-counter/rotation-deg', String(next));
  return true;
}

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
  persist();
}

/** Save locally and share with other devices (when a sync server is present). */
function persist() {
  saveSession(session);
  pushSession(session);
}

// ── Live sync ───────────────────────────────────────────────────────────────

const sync: { status: SyncStatus; clients: number } = { status: 'local', clients: 1 };

function rollResult(entry: RollEntry): ProductionResult {
  return { roll: entry.roll, paid: entry.paid, blocked: entry.blocked ?? entry.paid.map(() => emptyHand()) };
}

function hasProgress(s: Session): boolean {
  return Object.keys(s.state.buildings).length > 0 || s.state.rollLog.length > 0;
}

/** True when `remote` is a different game from `local`, not just a newer version of it. */
function isDifferentGame(local: Session, remote: Session, startup: boolean): boolean {
  const a = local.state.gameId;
  const b = remote.state.gameId;
  if (a || b) return a !== b;
  // Games saved before ids existed: on first connect, compare the boards themselves.
  return startup && JSON.stringify(local.state.hexes) !== JSON.stringify(remote.state.hexes);
}

function describe(s: Session): string {
  const st = s.state;
  const b = Object.keys(st.buildings).length;
  return `${st.players.length} players, ${st.hexes.length}-hex board, ${b} ${b === 1 ? 'building' : 'buildings'}, ${st.rollLog.length} ${st.rollLog.length === 1 ? 'roll' : 'rolls'}`;
}

/** Another device changed the game: adopt it, keeping this device's own view (mode, selection). */
function applyRemote(remote: Session | null, conflict: boolean, startup = false) {
  const before = session?.state.rollLog[0];
  const hadGame = session !== null;
  // Never lose a game silently: if a *different* game replaces one with progress, keep a backup.
  if (session && remote && hasProgress(session) && isDifferentGame(session, remote, startup)) {
    saveBackup(session);
    ui.backup = describe(session);
  } else if (!remote && session && hasProgress(session)) {
    saveBackup(session);
  }
  session = remote;
  saveSession(session);
  if (!session) {
    ui.result = null;
    render();
    return;
  }
  const state = session.state;
  const top = state.rollLog[0];
  if (top && (top.at ?? 0) > (before?.at ?? 0)) {
    // A new roll was entered elsewhere — show everyone what they get.
    ui.result = rollResult(top);
    ui.rollSeq++;
    freshRoll = true;
  } else if (!top || (before && (top.at ?? 0) < (before.at ?? 0))) {
    ui.result = null; // that roll was undone
  }
  // Joining a game whose map is already entered: start ready to play, not editing.
  if (!hadGame && ui.mode === 'map' && mapComplete(state)) {
    ui.mode = 'build';
    ui.focus = null;
  }
  if (ui.selectedHex !== null && ui.selectedHex >= state.hexes.length) ui.selectedHex = null;
  if (ui.selectedPlayer >= state.players.length) ui.selectedPlayer = 0;
  if (conflict) ui.notice = 'Another device changed the game at the same moment, so you are seeing their version.';

  // Keep anything half-typed in the map entry boxes.
  const active = document.activeElement as HTMLInputElement | null;
  const typing = active && (active.id === 'kb-terrain' || active.id === 'kb-number')
    ? { id: active.id, hex: ui.selectedHex, ...entryValues() }
    : null;
  render();
  if (typing && typing.hex === ui.selectedHex) {
    const { terrain, number } = entryInputs();
    if (terrain && number) {
      terrain.value = typing.terrain;
      number.value = typing.number;
      const el = typing.id === 'kb-terrain' ? terrain : number;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }
}

function entryValues() {
  const { terrain, number } = entryInputs();
  return { terrain: terrain?.value ?? '', number: number?.value ?? '' };
}

startSync(session, {
  onRemote: (remote, { conflict }) => applyRemote(remote, conflict),
  onStatus: (status, clients) => {
    sync.status = status;
    if (clients) sync.clients = clients;
    const el = root.querySelector('#sync-status');
    if (el) el.outerHTML = renderSyncStatus(sync.status, sync.clients);
  },
}).then((initial) => {
  if (initial !== session) applyRemote(initial, false, true);
});

// ── Render ──────────────────────────────────────────────────────────────────

function render() {
  if (!session) {
    root.innerHTML = renderSetup(setup.layout, setup.count, setup.names, setup.colors);
    return;
  }
  const state = session.state;
  const highlight = ui.result && ui.result.roll !== 7 && ui.mode !== 'map' ? ui.result.roll : null;
  const header = `
    ${renderHeader(session.history.length > 0, renderSyncStatus(sync.status, sync.clients), ui.view)}
    ${ui.backup ? renderBackupBanner(ui.backup) : ''}`;
  if (ui.view === 'stats') {
    root.innerHTML = header + renderStats(state);
    return;
  }
  root.innerHTML = `
    ${header}
    <main class="table ${freshRoll ? 'fresh' : ''} ${ui.mode === 'map' ? 'editing' : ''}">
      <div class="col-board">
        <div class="board-wrap">
          ${renderBoard(state, boardView(highlight))}
          <div class="board-tools">
            <button data-action="rotate" data-dir="-1" aria-label="Turn the board ${ROTATE_STEP}° anticlockwise" title="Turn ${ROTATE_STEP}° anticlockwise">↺</button>
            <label class="angle" title="Type an angle and press Enter">
              <input id="rotation-input" type="number" inputmode="decimal" step="1" value="${ui.rotation}" aria-label="Board rotation in degrees"/><span>°</span>
            </label>
            <button data-action="rotate" data-dir="1" aria-label="Turn the board ${ROTATE_STEP}° clockwise" title="Turn ${ROTATE_STEP}° clockwise">↻</button>
          </div>
        </div>
        ${renderToolbar(state, ui)}
        ${ui.mode === 'map' ? renderMapEditor(state, ui) : ''}
      </div>
      <div class="col-side">
        ${renderDicePad(ui.result?.roll ?? null)}
        ${renderResult(state, ui)}
        ${renderLog(state)}
      </div>
    </main>`;
  freshRoll = false;
  animateSpin();
  if (ui.focus) {
    const input = root.querySelector<HTMLInputElement>(`#kb-${ui.focus}`);
    input?.focus();
    input?.select();
    ui.focus = null;
  }
}

function boardView(highlight: number | null): BoardView {
  return { mode: ui.mode, selectedHex: ui.mode === 'map' ? ui.selectedHex : null, highlightRoll: highlight, rotation: ui.rotation };
}

function animateSpin() {
  if (spin === null) return;
  const board = root.querySelector<SVGElement>('.board');
  if (board) {
    board.style.setProperty('--spin-from', `${-spin}deg`);
    board.classList.add('spin');
  }
  spin = null;
}

/** Turning the board only redraws the board, so the angle box keeps focus and what's typed in it. */
function redrawBoard() {
  const svg = root.querySelector('.board');
  if (!svg || !session) return render();
  const highlight = ui.result && ui.result.roll !== 7 && ui.mode !== 'map' ? ui.result.roll : null;
  svg.outerHTML = renderBoard(session.state, boardView(highlight));
  animateSpin();
  const input = root.querySelector<HTMLInputElement>('#rotation-input');
  if (input) input.value = String(ui.rotation);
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
  if (el.id === 'rotation-input' && session) {
    const input = el as HTMLInputElement;
    const value = Number(input.value);
    if (input.value.trim() !== '' && Number.isFinite(value) && setRotation(value)) redrawBoard();
    else input.value = String(ui.rotation); // e.g. 400 when already at 40°
    return;
  }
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
  persist();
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
  if (el.id === 'rotation-input' && e.key === 'Enter') {
    e.preventDefault();
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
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
      persist();
      ui.result = null;
      break;

    case 'new-game':
      if (!confirm(sync.status === 'local'
        ? 'Start a new game? The current board will be cleared.'
        : 'Start a new game? The board will be cleared on every connected device.')) return;
      setup.layout = state.layout;
      setup.count = state.players.length;
      state.players.forEach((p, i) => { setup.names[i] = p.name; setup.colors[i] = p.color; });
      session = null;
      persist();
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

    case 'restore-backup': {
      const backup = loadBackup();
      if (!backup) { ui.backup = null; break; }
      if (!confirm(`Replace the current game with this device's backup (${describe(backup)}) on every connected device?`)) return;
      // Undo stays available: the game being replaced becomes the previous step.
      session = { state: backup.state, history: [...backup.history, session.state].slice(-50) };
      persist();
      ui.backup = null;
      ui.result = null;
      break;
    }

    case 'view':
      ui.view = d.view === 'stats' ? 'stats' : 'table';
      window.scrollTo({ top: 0 });
      break;

    case 'rotate':
      setRotation(ui.rotation + (Number(d.dir) === -1 ? -ROTATE_STEP : ROTATE_STEP));
      redrawBoard();
      return;

    case 'dismiss-backup':
      ui.backup = null;
      break;

    case 'entry-mode':
      ui.entryFields = d.fields as EntryFields;
      localStorage.setItem('settlers-counter/entry-fields', ui.entryFields);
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

    default:
      return;
  }
  render();
});

render();
