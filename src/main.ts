import './style.css';
import { MAX_TILT, normalizeDegrees, normalizeTilt } from './board/geometry';
import { LAYOUTS } from './board/layouts';
import {
  applyRoll,
  type AwardKind,
  canRedo,
  canUndo,
  clearHex,
  cloneState,
  commit,
  moveRobber,
  newGame,
  endGame,
  gameEnded,
  gameStarted,
  mapComplete,
  mapLocked,
  placeBuilding,
  placeRoad,
  redo,
  removeBuilding,
  removeRoad,
  type Session,
  setAward,
  setAllowDistanceBreak,
  setFeature,
  setHexNumber,
  setHexTerrain,
  startGame,
  toggleHarbor,
  undo,
  violatesDistance,
} from './engine/actions';
import { applyHexEntry, type EntryFields, entryIsPending, hexEntryText, parseTerrainKey } from './engine/entry';
import { emptyHand, type ProductionResult } from './engine/production';
import { addEntries, withLedger } from './engine/ledger';
import { currentPlayer as scrabbleTurn, isScrabble, newScrabbleGame, MAX_SCRABBLE_PLAYERS, turnsOf as scrabbleTurns } from './engine/scrabble/actions';
import { shuffleHarbors, shuffleMap, shuffleNumbers, shuffleTerrain } from './engine/random';
import { frameVersions, type SavedVersion } from './replay';
import { playerOutlooks } from './engine/stats';
import { gameName } from './games';
import { local, session as tabStore } from './store';
import { forgetGmPassword, type GameCreds, getCreds, knownGames, saveCreds, suggestPassword } from './identity';
import * as api from './net/api';
import { loadBackup, loadSession, saveBackup, saveSession } from './storage';
import { connectGame, pushSession, setGmPassword, type SyncStatus } from './sync';
import type { Feature, GameKind, GameState, HarborKind, LayoutId, RollEntry, Terrain } from './types';
import { type BoardView, type Mode, renderBoard } from './ui/board';
import { renderClaim, renderHome, renderJoinPassword, renderLoading, renderWho } from './ui/home';
import { copyText, fillQr, inviteLink, renderInvite } from './ui/invite';
import {
  renderBackupBanner,
  renderDicePad,
  renderHeader,
  renderLog,
  renderMapEditor,
  renderResult,
  renderSetup,
  renderStartCard,
  renderSyncStatus,
  renderToolbar,
  terrainPreview,
  type MapStart,
  type UIState,
} from './ui/panels';
import { renderEndGameConfirm, renderGameOver, suggestedWinner } from './ui/endGame';
import { entryText, renderLedgerList, renderReplayBar } from './ui/ledger';
import { parseRoll, renderRollEntry, renderRollPreview } from './ui/rollEntry';
import { renderScoreboard } from './ui/scoreboard';
import {
  fitFor, newScrabbleUI, renderMovePanel, renderRecent, renderScrabbleBoard, renderScrabbleEnd, renderScrabbleScoreboard,
  renderScrabbleStats,
} from './ui/scrabble';
import {
  handleScrabbleAction, handleScrabbleChange, handleScrabbleInput, handleScrabbleKey, type ScrabbleContext,
} from './ui/scrabbleActions';
import { renderStats } from './ui/stats';
import { DEFAULT_NAMES, escapeHtml, PLAYER_COLORS } from './ui/theme';

const root = document.querySelector<HTMLDivElement>('#app')!;

// ── App state ───────────────────────────────────────────────────────────────

type Screen = 'loading' | 'home' | 'setup' | 'password' | 'claim' | 'who' | 'game';

const app = {
  /** A sync server is reachable (otherwise the game lives on this device only). */
  online: false,
  screen: 'loading' as Screen,
  gameId: null as string | null,
  creds: null as GameCreds | null,
  isGM: false,
  /** Which player this device belongs to (null = just watching). */
  me: null as number | null,
  /** Address other devices can reach this server on, for invite links. */
  lanUrl: null as string | null,
  error: null as string | null,
  /** GM is setting up a new game in place of the current one (same code and passwords). */
  restarting: false,
};

let session: Session | null = null;
const setup = {
  game: 'catan' as GameKind,
  layout: 'base' as LayoutId,
  count: 4,
  names: [...DEFAULT_NAMES],
  colors: [...PLAYER_COLORS],
  joinPassword: suggestPassword(),
  features: { roads: true, harbors: true } as Record<Feature, boolean>,
  map: { random: false, terrain: true, numbers: true, harbors: true } as MapStart,
};
const ui: UIState = {
  mode: 'map',
  prevMode: 'build',
  selectedPlayer: 0,
  harborKind: 'any',
  selectedHex: null,
  result: null,
  rollSeq: 0,
  notice: null,
  pendingRoll: null,
  rollEntry: null,
  endGame: null,
  separateRed: local.get('separate-red') !== 'off',
  confirmRolls: local.get('confirm-rolls') !== 'off',
  showInvite: false,
  backup: null,
  view: 'table',
  ledgerFilter: 'all',
  rotation: loadRotation(),
  tilt: normalizeTilt(Number(local.get('tilt-deg'))),
  sbRotation: normalizeDegrees(Number(local.get('sb-rotation'))),
  dim: local.get('view3d') === '3d' ? '3d' : '2d',
  entryFields: (local.get('entry-fields') as EntryFields | null) ?? 'both',
  focus: null,
  entryStatus: null,
  scrabble: newScrabbleUI(),
};
const sync: { status: SyncStatus; clients: number } = { status: 'local', clients: 1 };

/** Only auto-focus the keyboard entry on devices with a mouse — avoids popping up phone keyboards. */
const finePointer = window.matchMedia('(pointer: fine)').matches;
let freshRoll = false;
/** Degrees the board just turned by, so it animates from its old angle once. */
let spin: number | null = null;
const ROTATE_STEP = 15;

/** Can this device change the game? Everyone on a device-only game; online only the game master. */
const canEdit = () => !app.online || app.isGM;

// ── Rotation (per device) ───────────────────────────────────────────────────

/** Rotation in degrees. Older versions stored 60° steps (0–5) under another key. */
function loadRotation(): number {
  const deg = local.get('rotation-deg');
  if (deg !== null) return normalizeDegrees(Number(deg));
  return normalizeDegrees((Number(local.get('rotation')) || 0) * 60);
}

// ── 3D board (loaded on demand) ─────────────────────────────────────────────

type Board3DInstance = import('./three/board3d').Board3D;
let board3d: Board3DInstance | null = null;
let board3dLoading: Promise<void> | null = null;
const glOk = (() => {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
})();

function loadCamera() {
  try {
    return JSON.parse(local.get('camera3d') ?? 'null');
  } catch {
    return null;
  }
}

function ensure3d(): Promise<void> {
  board3dLoading ??= import('./three/board3d')
    .then((mod) => {
      board3d = new mod.Board3D({
        onPick: (pick) => runAction(pick),
        onCamera: (camera) => local.set('camera3d', JSON.stringify(camera)),
        savedCamera: loadCamera(),
      });
      (window as unknown as { __board3d?: Board3DInstance }).__board3d = board3d; // handy for tests
      render();
    })
    .catch(() => {
      board3dLoading = null;
      ui.dim = '2d';
      ui.notice = 'Couldn’t load the 3D board. Reload the page to try again.';
      render();
    });
  return board3dLoading;
}

/** After a render: put the 3D canvas into the page's slot and show this state. */
function sync3d(state: GameState, view: { mode: Mode; highlightRoll: number | null; myBest: number[] }) {
  const slot = root.querySelector<HTMLElement>('.board3d-slot');
  if (!slot) return;
  if (!board3d) {
    slot.innerHTML = '<p class="board3d-loading">Loading 3D…</p>';
    void ensure3d();
    return;
  }
  board3d.mount(slot);
  board3d.update(state, { mode: view.mode === 'map' ? 'view' : view.mode, highlightRoll: view.highlightRoll, myBest: view.myBest, rotation: ui.rotation });
}

// ── Scrabble: 3D board and turning the flat one ─────────────────────────────

type Scrabble3DInstance = import('./three/scrabble3d').Scrabble3D;
let scrabble3d: Scrabble3DInstance | null = null;
let scrabble3dLoading: Promise<void> | null = null;

function loadScrabbleCamera() {
  try {
    return JSON.parse(local.get('camera3d-scrabble') ?? 'null');
  } catch {
    return null;
  }
}

function ensureScrabble3d(): Promise<void> {
  scrabble3dLoading ??= import('./three/scrabble3d')
    .then((mod) => {
      scrabble3d = new mod.Scrabble3D({
        onPick: (pick) => runAction(pick),
        onCamera: (camera) => local.set('camera3d-scrabble', JSON.stringify(camera)),
        savedCamera: loadScrabbleCamera(),
      });
      (window as unknown as { __scrabble3d?: Scrabble3DInstance }).__scrabble3d = scrabble3d; // handy for tests
      render();
    })
    .catch(() => {
      scrabble3dLoading = null;
      ui.dim = '2d';
      ui.notice = 'Couldn’t load the 3D board. Reload the page to try again.';
      render();
    });
  return scrabble3dLoading;
}

/** After a render: put the 3D Scrabble board into the page's slot and show this game. */
function syncScrabble3d(state: GameState, editable: boolean) {
  const slot = root.querySelector<HTMLElement>('.board3d-slot');
  if (!slot) return;
  if (!scrabble3d) {
    slot.innerHTML = '<p class="board3d-loading">Loading 3D…</p>';
    void ensureScrabble3d();
    return;
  }
  scrabble3d.mount(slot);
  scrabble3d.update(state, { editable, ui: editable ? ui.scrabble ?? null : null, rotation: ui.sbRotation ?? 0 });
}

/** Redraw the 3D board for what's on screen now (live game, or the replayed point in the Ledger tab). */
function redraw3dScrabble() {
  if (!session || !isScrabble(session.state) || ui.dim !== '3d' || !glOk) return;
  if (ui.view === 'ledger') syncScrabble3d(ledgerShown(session.state).shown, false);
  else syncScrabble3d(session.state, canEdit() && !gameEnded(session.state));
}

function setSbRotation(degrees: number) {
  ui.sbRotation = normalizeDegrees(degrees);
  local.set('sb-rotation', String(ui.sbRotation));
}

/** Turn the flat Scrabble board on this device, animating from where it was. */
function applySbRotation() {
  const rot = ui.sbRotation ?? 0;
  const svg = root.querySelector<SVGElement>('.sb-board');
  svg?.style.setProperty('--sb-rot', `${rot}deg`);
  svg?.style.setProperty('--sb-fit', fitFor(rot).toFixed(4));
  const input = root.querySelector<HTMLInputElement>('#sb-rotation-input');
  if (input) input.value = String(rot);
}

/** 2D/3D switch plus turning controls over the Scrabble board (per device, like the hex board's). */
function scrabbleTools(show3d: boolean): string {
  const dims = `
      <div class="dim-switch" role="group" aria-label="Board view">
        <button class="${ui.dim === '2d' ? 'on' : ''}" data-action="dim" data-dim="2d" aria-pressed="${ui.dim === '2d'}">2D</button>
        <button class="${ui.dim === '3d' ? 'on' : ''}" data-action="dim" data-dim="3d" aria-pressed="${ui.dim === '3d'}" ${glOk ? '' : 'disabled title="This browser can\'t draw 3D"'}>3D</button>
      </div>`;
  if (show3d) {
    return `<div class="board-tools">${dims}<button class="reset-3d" data-action="reset-3d" title="Back to the starting view">Reset view</button><span class="tools-hint">Drag to turn · pinch or scroll to zoom</span></div>`;
  }
  return `<div class="board-tools">${dims}
      <div class="tools-row">
        <button data-action="sb-rotate" data-dir="-1" aria-label="Turn the board 90° anticlockwise" title="Turn 90° anticlockwise">↺</button>
        <label class="angle" title="Turn the board to face you: type an angle and press Enter">
          <input id="sb-rotation-input" type="number" inputmode="decimal" step="1" value="${ui.sbRotation ?? 0}" aria-label="Board rotation in degrees"/><span>°</span>
        </label>
        <button data-action="sb-rotate" data-dir="1" aria-label="Turn the board 90° clockwise" title="Turn 90° clockwise">↻</button>
      </div>
    </div>`;
}

function setTilt(degrees: number) {
  ui.tilt = normalizeTilt(degrees);
  local.set('tilt-deg', String(ui.tilt));
}

/** Rotation and tilt controls over the board (both per device), or the 3D view's controls. */
function boardTools(show3d = false, forcedFlat = false): string {
  const dims = `
            <div class="dim-switch" role="group" aria-label="Board view">
              <button class="${ui.dim === '2d' ? 'on' : ''}" data-action="dim" data-dim="2d" aria-pressed="${ui.dim === '2d'}">2D</button>
              <button class="${ui.dim === '3d' ? 'on' : ''}" data-action="dim" data-dim="3d" aria-pressed="${ui.dim === '3d'}" ${glOk ? '' : 'disabled title="This browser can\'t draw 3D"'}>3D</button>
            </div>`;
  if (show3d) {
    return `
          <div class="board-tools">
            ${dims}
            <button class="reset-3d" data-action="reset-3d" title="Back to the starting view">Reset view</button>
            <span class="tools-hint">Drag to turn · pinch or scroll to zoom</span>
          </div>`;
  }
  return `
          <div class="board-tools">
            ${dims}
            ${forcedFlat ? '<span class="tools-hint">Map editing uses the flat board</span>' : ''}
            <div class="tools-row">
              <button data-action="rotate" data-dir="-1" aria-label="Turn the board ${ROTATE_STEP}° anticlockwise" title="Turn ${ROTATE_STEP}° anticlockwise">↺</button>
              <label class="angle" title="Type an angle and press Enter">
                <input id="rotation-input" type="number" inputmode="decimal" step="1" value="${ui.rotation}" aria-label="Board rotation in degrees"/><span>°</span>
              </label>
              <button data-action="rotate" data-dir="1" aria-label="Turn the board ${ROTATE_STEP}° clockwise" title="Turn ${ROTATE_STEP}° clockwise">↻</button>
            </div>
            <label class="tilt" title="Lean the board back to match how it looks from your seat. Double-click to reset.">
              <span>Tilt</span>
              <input id="tilt-input" type="range" min="0" max="${MAX_TILT}" step="5" value="${ui.tilt}" aria-label="Board tilt in degrees"/>
              <output id="tilt-value">${ui.tilt}°</output>
            </label>
          </div>`;
}

function setRotation(degrees: number) {
  const next = normalizeDegrees(degrees);
  let delta = next - ui.rotation;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  if (!delta) return false;
  ui.rotation = next;
  spin = delta;
  local.set('rotation-deg', String(next));
  return true;
}

// ── Map helpers ─────────────────────────────────────────────────────────────

function selectHex(id: number | null) {
  ui.selectedHex = id;
  ui.entryStatus = null;
  ui.focus = id !== null && finePointer ? entryFocus() : null;
}

/** The box the cursor goes to when arriving on a hex. */
function entryFocus(): 'terrain' | 'number' {
  return ui.entryFields === 'number' ? 'number' : 'terrain';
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

/** Start editing where it makes sense: the map until the game starts, then building. */
function editModeFor(state: GameState): Mode {
  return gameStarted(state) ? 'build' : 'map';
}

/** Keep the mode legal for the game's phase (it can change from another device, or by undo). */
function fixModeForPhase(state: GameState) {
  if (!canEdit()) return;
  if (!gameStarted(state) && ui.mode !== 'map') {
    ui.mode = 'map';
  } else if (ui.mode === 'map' && mapLocked(state)) {
    ui.mode = 'build';
    ui.selectedHex = null;
  }
}

/** Tell the game master when their first build has just locked the map. */
function noteLock(before: GameState) {
  if (session && !mapLocked(before) && mapLocked(session.state)) {
    ui.notice = 'First build made, so the map is now locked. Undo it to edit the map again.';
  }
}

function mapDoneNotice(state: GameState): string {
  return gameStarted(state) ? 'Map complete.' : 'Map complete. Press Start game when you’re happy with the board.';
}

// ── Saving ──────────────────────────────────────────────────────────────────

function update(next: GameState) {
  if (!session || !canEdit() || next === session.state) return;
  session = commit(session, withLedger(session.state, next));
  persist();
}

/** Device-only games save locally; online games are saved on the server (game master only). */
function persist() {
  if (app.online) pushSession(session);
  else saveSession(session);
}

function describeShort(s: Session | null): string {
  if (!s) return 'not set up yet';
  return `${gameName(s.state)} · ${s.state.players.length} players${isScrabble(s.state) ? '' : ` · ${s.state.hexes.length} hexes`}`;
}

function describe(s: Session): string {
  const st = s.state;
  if (isScrabble(st)) return `${st.players.length} players, Scrabble, ${scrabbleTurns(st).length} turns`;
  const b = Object.keys(st.buildings).length;
  return `${st.players.length} players, ${st.hexes.length}-hex board, ${b} ${b === 1 ? 'building' : 'buildings'}, ${st.rollLog.length} ${st.rollLog.length === 1 ? 'roll' : 'rolls'}`;
}

// ── Live updates ────────────────────────────────────────────────────────────

function rollResult(entry: RollEntry): ProductionResult {
  return { roll: entry.roll, paid: entry.paid, blocked: entry.blocked ?? entry.paid.map(() => emptyHand()) };
}

function hasProgress(s: Session): boolean {
  return Object.keys(s.state.buildings).length > 0 || s.state.rollLog.length > 0;
}

/** The game changed on another device: adopt it, keeping this device's own view. */
function applyRemote(remote: Session | null, conflict: boolean) {
  const before = session?.state.rollLog[0];
  // A game master never loses a different game silently (e.g. another GM device restarted it).
  if (app.isGM && session && remote && hasProgress(session) && session.state.gameId !== remote.state.gameId) {
    saveBackup(session);
    ui.backup = describe(session);
  }
  session = remote;
  if (!session) {
    ui.result = null;
    render();
    return;
  }
  const state = session.state;
  const top = state.rollLog[0];
  if (top && (top.at ?? 0) > (before?.at ?? 0)) {
    // A new roll was entered — show everyone what they get.
    ui.result = rollResult(top);
    ui.rollSeq++;
    freshRoll = true;
  } else if (!top || (before && (top.at ?? 0) < (before.at ?? 0))) {
    ui.result = null; // that roll was undone
  }
  if (ui.selectedHex !== null && ui.selectedHex >= state.hexes.length) ui.selectedHex = null;
  if (ui.selectedPlayer >= state.players.length) ui.selectedPlayer = 0;
  if (app.me !== null && app.me >= state.players.length) app.me = null;
  if (conflict) ui.notice = 'Another game-master device changed the game at the same moment, so you are seeing its version.';
  if (app.screen === 'who' || app.restarting) return void render();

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

const syncHandlers = {
  onRemote: (remote: Session | null, { conflict }: { conflict: boolean }) => applyRemote(remote, conflict),
  onStatus: (status: SyncStatus, clients: number) => {
    sync.status = status;
    if (clients) sync.clients = clients;
    const el = root.querySelector('#sync-status');
    if (el) el.outerHTML = renderSyncStatus(sync.status, sync.clients);
  },
  onNotGm: (message: string) => {
    if (app.gameId) forgetGmPassword(app.gameId);
    app.isGM = false;
    setGmPassword(undefined);
    ui.mode = 'view';
    ui.notice = message;
    render();
  },
};

// ── Start-up and routing ────────────────────────────────────────────────────

async function boot() {
  render();
  try {
    const h = await api.health();
    app.online = true;
    app.lanUrl = h.lanUrls[0] ?? null;
  } catch {
    app.online = false;
  }

  if (!app.online) {
    // No server (GitHub Pages, plain `vite`): one game on this device, you control it.
    session = loadSession();
    app.isGM = true;
    app.screen = session ? 'game' : 'setup';
    if (session) ui.mode = editModeFor(session.state);
    return render();
  }

  const id = new URLSearchParams(location.search).get('game');
  if (!id) {
    app.screen = 'home';
    return render();
  }
  app.gameId = id;
  const key = new URLSearchParams(location.hash.slice(1)).get('key');
  if (key) {
    saveCreds(id, { password: key });
    history.replaceState(null, '', `?game=${encodeURIComponent(id)}`); // keep the password out of the address bar
  }

  try {
    const info = await api.gameInfo(id);
    if (!info.claimed) {
      app.screen = 'claim';
      return render();
    }
  } catch (err) {
    app.screen = 'home';
    app.error = err instanceof api.ApiError && err.status === 404 ? `There's no game with the code "${id}".` : (err as Error).message;
    return render();
  }

  app.creds = getCreds(id);
  if (!app.creds?.password) {
    app.screen = 'password';
    return render();
  }
  await connect();
}

async function connect() {
  const id = app.gameId!;
  const creds = (app.creds = getCreds(id)!);
  let initial: Session | null;
  try {
    initial = await connectGame({ gameId: id, password: creds.password }, syncHandlers);
  } catch (err) {
    if (err instanceof api.ApiError && err.status === 401) {
      app.screen = 'password';
      app.error = "That password didn't work.";
    } else {
      app.screen = 'home';
      app.error = (err as Error).message;
    }
    return render();
  }

  app.isGM = false;
  if (creds.gmPassword) {
    try {
      await api.checkGm(id, creds.gmPassword);
      app.isGM = true;
      setGmPassword(creds.gmPassword);
    } catch {
      forgetGmPassword(id);
    }
  }

  session = initial;
  app.me = creds.playerIndex ?? null;
  if (session && app.me !== null && app.me >= session.state.players.length) app.me = null;
  saveCreds(id, { title: describeShort(session) });
  ui.mode = app.isGM && session ? editModeFor(session.state) : 'view';
  if (ui.mode === 'map' && session) selectHex(nextIncompleteHex(session.state, -1));
  const top = session?.state.rollLog[0];
  if (top) ui.result = rollResult(top);

  if (tabStore.get('just-created') === id) {
    tabStore.remove('just-created');
    ui.showInvite = true;
  }
  app.screen = !app.isGM && creds.playerIndex === undefined ? 'who' : 'game';
  app.error = null;
  render();
}

// ── Render ──────────────────────────────────────────────────────────────────

function render() {
  document.title = app.screen === 'game' && session ? `${gameName(session.state)} · Game Ledger` : 'Game Ledger';
  switch (app.screen) {
    case 'loading':
      root.innerHTML = renderLoading();
      return;
    case 'home':
      root.innerHTML = renderHome(knownGames(), app.error);
      return;
    case 'password':
      root.innerHTML = renderJoinPassword(app.gameId ?? '', app.error);
      return;
    case 'claim':
      root.innerHTML = renderClaim(app.gameId ?? '', 'already on the board', setup.joinPassword, app.error);
      return;
    case 'setup':
      root.innerHTML = renderSetup(setup.layout, setup.count, setup.names, setup.colors, app.online
        ? { joinPassword: app.restarting ? undefined : setup.joinPassword, restart: app.restarting, error: app.error, ...setupExtras() }
        : { error: app.error, ...setupExtras() });
      return;
    case 'who':
      root.innerHTML = session
        ? renderWho(session.state, { gameId: app.gameId ?? '', isGM: app.isGM, me: app.creds?.playerIndex === undefined ? undefined : app.me, error: app.error })
        : renderLoading();
      return;
    case 'game':
      return renderGame();
  }
}

/** The payout card always shows the latest roll in the log, on every device (so undo/redo stay in step). */
function syncResult() {
  const top = session?.state.rollLog[0];
  ui.result = top ? rollResult(top) : null;
}

function renderGame() {
  syncResult();
  if (session) fixModeForPhase(session.state);
  const me = app.me;
  const meName = session && me !== null ? session.state.players[me]?.name ?? null : null;
  const header = `
    ${renderHeader({
      canUndo: !!session && canUndo(session),
      canRedo: !!session && canRedo(session),
      canEdit: canEdit(),
      online: app.online,
      isGM: app.isGM,
      meLabel: meName ?? (app.isGM ? 'Game master' : null),
      meColor: session && me !== null ? session.state.players[me]?.color ?? null : null,
      syncStatus: renderSyncStatus(sync.status, sync.clients),
      view: ui.view,
      canEnd: !!session && gameStarted(session.state) && !gameEnded(session.state),
      gameName: session ? gameName(session.state) : undefined,
    })}
    ${ui.backup && app.isGM ? renderBackupBanner(ui.backup) : ''}`;

  if (!session) {
    root.innerHTML = `${header}<main class="setup"><div class="setup-card"><h1>Waiting…</h1><p class="lede">The game master hasn't set up the board yet.</p></div></main>`;
    return;
  }
  const state = session.state;
  if (isScrabble(state)) return renderScrabbleGame(header, state);
  if (ui.view === 'stats') {
    root.innerHTML = header + renderStats(state, me);
    return;
  }
  if (ui.view === 'ledger') {
    root.innerHTML = header + renderLedgerView(state, me);
    animateSpin();
    if (ui.dim === '3d' && glOk) {
      const { shown, entry } = ledgerShown(state);
      const myBestShown = me !== null ? playerOutlooks(shown)[me]?.bestRolls ?? [] : [];
      sync3d(shown, { mode: 'view', highlightRoll: entry?.kind === 'roll' && entry.roll !== 7 ? entry.roll ?? null : null, myBest: myBestShown });
    }
    return;
  }
  const myBest = me !== null ? playerOutlooks(state)[me]?.bestRolls ?? [] : [];
  const ended = gameEnded(state);
  const edit = canEdit() && !ended;
  const editingMap = edit && ui.mode === 'map';
  const show3d = ui.dim === '3d' && glOk && !editingMap;
  root.innerHTML = `
    ${header}
    <main class="table ${freshRoll ? 'fresh' : ''} ${editingMap ? 'editing' : ''}">
      <div class="col-board">
        <div class="board-wrap">
          ${show3d ? '<div class="board3d-slot"></div>' : renderBoard(state, boardView(myBest))}
          ${boardTools(show3d, ui.dim === '3d' && editingMap)}
        </div>
        ${ended ? '' : edit ? renderToolbar(state, ui) : viewerNote(myBest)}
      </div>
      <div class="col-side">
        ${editingMap
          // Editing the map: the board gets the room, the editor sits beside it.
          ? `${gameStarted(state) ? '' : renderStartCard(state)}${renderMapEditor(state, ui)}`
          : `${ended ? renderGameOver(state, canEdit()) : ''}${edit ? (gameStarted(state) ? renderDicePad(ui.result?.roll ?? null, ui.pendingRoll, ui.confirmRolls) : renderStartCard(state)) : ''}
        ${ended ? '' : renderResult(state, ui, me, myBest, edit) || (edit ? '' : '<section class="panel waiting"><p class="muted">Waiting for the next roll…</p></section>')}
        ${renderScoreboard(state, { isGM: edit, me })}
        ${renderLog(state)}`}
      </div>
    </main>
    ${ui.showInvite && app.isGM && app.gameId && app.creds ? renderInvite(currentInviteLink(), app.gameId, app.creds.password, !app.lanUrl && isLocalhost()) : ''}
    ${ui.rollEntry !== null && edit ? renderRollEntry(ui.rollEntry, state) : ''}
    ${ui.endGame && canEdit() && !ended ? renderEndGameConfirm(state, ui.endGame.winner) : ''}`;
  freshRoll = false;
  animateSpin();
  if (show3d) {
    const bv = boardView(myBest);
    sync3d(state, { mode: bv.mode, highlightRoll: bv.highlightRoll, myBest });
  }
  if (ui.showInvite) void fillQr(currentInviteLink());
  if (ui.rollEntry !== null) {
    const input = root.querySelector<HTMLInputElement>('#roll-entry');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }
  if (ui.focus) {
    const input = root.querySelector<HTMLInputElement>(`#kb-${ui.focus}`);
    input?.focus();
    input?.select();
    ui.focus = null;
  }
}

/** The Scrabble table: board, the game master's move panel, scores. Stats and Ledger share the generic tabs. */
function renderScrabbleGame(header: string, state: GameState) {
  const me = app.me;
  if (ui.view === 'stats') {
    root.innerHTML = header + renderScrabbleStats(state, me);
    return;
  }
  if (ui.view === 'ledger') {
    root.innerHTML = header + renderLedgerView(state, me);
    redraw3dScrabble();
    return;
  }
  const ended = gameEnded(state);
  const edit = canEdit() && !ended;
  const sbUi = (ui.scrabble ??= newScrabbleUI());
  const show3d = ui.dim === '3d' && glOk;
  const turn = state.players[scrabbleTurn(state)];
  root.innerHTML = `
    ${header}
    <main class="table scrabble">
      <div class="col-board">
        <div class="board-wrap sb-wrap">
          ${scrabbleTools(show3d)}
          ${show3d ? '<div class="board3d-slot"></div>' : renderScrabbleBoard(state, { editable: edit, ui: edit ? sbUi : null, rotation: ui.sbRotation })}
        </div>
        ${edit || ended ? '' : `<p class="hint">${ui.notice ? `<strong>${escapeHtml(ui.notice)}</strong> ` : ''}${escapeHtml(turn?.name ?? 'Someone')} is up. Only the game master enters words.</p>`}
      </div>
      <div class="col-side">
        ${ended ? renderGameOver(state, canEdit()) : ''}
        ${edit ? renderMovePanel(state, sbUi) : ''}
        ${renderScrabbleScoreboard(state, me)}
        ${renderRecent(state)}
      </div>
    </main>
    ${ui.showInvite && app.isGM && app.gameId && app.creds ? renderInvite(currentInviteLink(), app.gameId, app.creds.password, !app.lanUrl && isLocalhost()) : ''}
    ${edit && sbUi.end ? renderScrabbleEnd(state, sbUi.end) : ''}`;
  if (ui.showInvite) void fillQr(currentInviteLink());
  if (show3d) syncScrabble3d(state, edit);
}

function viewerNote(myBest: number[]): string {
  const best = myBest.length ? ` Your best ${myBest.length === 1 ? 'number is' : 'numbers are'} <b>${myBest.join(' and ')}</b>, ringed in gold.` : '';
  const setting = session && !gameStarted(session.state) ? 'The game master is still setting up the board.' : 'Only the game master can change the board.';
  return `<p class="hint">${ui.notice ? `<strong>${escapeHtml(ui.notice)}</strong> ` : ''}${setting}${best}</p>`;
}

function isLocalhost() {
  return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname);
}

function currentInviteLink(): string {
  const base = isLocalhost() && app.lanUrl ? `${app.lanUrl}/` : `${location.origin}${location.pathname}`;
  return inviteLink(base, app.gameId ?? '', app.creds?.password ?? '');
}

function boardView(myBest: number[] = []): BoardView {
  const highlight = ui.result && ui.result.roll !== 7 && !(canEdit() && ui.mode === 'map') ? ui.result.roll : null;
  return {
    mode: canEdit() && !(session && gameEnded(session.state)) ? ui.mode : 'view',
    selectedHex: canEdit() && ui.mode === 'map' ? ui.selectedHex : null,
    highlightRoll: highlight,
    rotation: ui.rotation,
    tilt: ui.tilt,
    myBest,
  };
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
  if (!svg || !session || ui.view === 'ledger') return render();
  const myBest = app.me !== null ? playerOutlooks(session.state)[app.me]?.bestRolls ?? [] : [];
  svg.outerHTML = renderBoard(session.state, boardView(myBest));
  animateSpin();
  const input = root.querySelector<HTMLInputElement>('#rotation-input');
  if (input) input.value = String(ui.rotation);
}

// ── Ledger and replay ───────────────────────────────────────────────────────

/** Replay works from the server's saved versions; each device replays on its own. */
const replay = {
  /** Ledger position shown, or null for the live game. */
  index: null as number | null,
  versions: null as SavedVersion[] | null,
  fetchedAt: 0,
  states: new Map<number, GameState>(),
  playing: null as ReturnType<typeof setInterval> | null,
  loading: false,
  error: null as string | null,
};
const REPLAY_STEP_MS = 1200;

const canReplay = () => app.online && !!app.gameId && !!app.creds?.password;

function stopReplay() {
  if (replay.playing) clearInterval(replay.playing);
  replay.playing = null;
  replay.index = null;
  replay.error = null;
}

/** The game as it was right after ledger entry `index` (null while not loaded / not saved yet). */
function replayState(index: number): GameState | null {
  if (!session) return null;
  const ledger = session.state.ledger ?? [];
  const frames = frameVersions(ledger, replay.versions ?? []);
  const v = frames[index];
  if (v === null || v === undefined) return index === ledger.length - 1 ? session.state : null;
  const saved = replay.states.get(v);
  return saved ? { ...saved, ledger: ledger.slice(0, index + 1) } : null;
}

async function showReplayAt(index: number) {
  if (!session || !canReplay() || !app.gameId || !app.creds) return;
  const ledger = session.state.ledger ?? [];
  if (!ledger.length) return;
  replay.index = Math.max(0, Math.min(ledger.length - 1, index));
  replay.error = null;
  try {
    // The list of saved versions grows during the game: refresh it now and then.
    if (!replay.versions || Date.now() - replay.fetchedAt > 3000) {
      replay.loading = true;
      render();
      replay.versions = (await api.gameHistory(app.gameId, app.creds.password)).versions;
      replay.fetchedAt = Date.now();
    }
    const frames = frameVersions(ledger, replay.versions);
    // Fetch this board plus the next stretch, so playing doesn't stall on every step.
    const wanted = [...new Set(frames.slice(replay.index, replay.index + 40).filter((v): v is number => v !== null))]
      .filter((v) => !replay.states.has(v));
    if (wanted.length) {
      replay.loading = true;
      render();
      const { states } = await api.historyStates(app.gameId, app.creds.password, wanted.slice(0, 60));
      for (const s of states) replay.states.set(s.version, s.state);
    }
    if (frames[replay.index] === null && replay.index !== ledger.length - 1) {
      replay.error = 'This point was never saved on the server (it happened before replay existed).';
    }
  } catch (err) {
    replay.error = `Couldn't load the replay: ${(err as Error).message}`;
  } finally {
    replay.loading = false;
  }
  render();
}

function toggleReplayPlay() {
  if (!session) return;
  if (replay.playing) {
    clearInterval(replay.playing);
    replay.playing = null;
    return render();
  }
  const last = (session.state.ledger?.length ?? 0) - 1;
  if (last < 0) return;
  const start = replay.index === null || replay.index >= last ? 0 : replay.index;
  replay.playing = setInterval(() => {
    if (replay.loading) return;
    const next = (replay.index ?? -1) + 1;
    if (!session || next > (session.state.ledger?.length ?? 0) - 1) {
      clearInterval(replay.playing!);
      replay.playing = null;
      return render();
    }
    void showReplayAt(next);
  }, REPLAY_STEP_MS);
  void showReplayAt(start);
}

/** Game master: make the replayed point the live game again (an undoable change, written in the ledger). */
async function rewindToReplay() {
  if (!session || !canEdit() || replay.index === null) return;
  const index = replay.index;
  const past = replayState(index);
  const entry = session.state.ledger?.[index];
  if (!past || !entry) return;
  if (!confirm(`Rewind the game to this point?\n\n"${entryText(entry, session.state.players)}"\n\nEverything after it is taken off the board. The ledger keeps a record, and Undo brings it all back.`)) return;
  const restored = addEntries({ ...cloneState(past), ledger: session.state.ledger ?? [] }, [
    { kind: 'rewind', text: `Game rewound to entry ${index + 1}: ${entryText(entry, session.state.players)}` },
  ]);
  session = commit(session, restored);
  persist();
  stopReplay();
  ui.result = null;
  ui.view = 'table';
  ui.notice = 'Game rewound. Undo to go back.';
  render();
}

/** What the Ledger tab's board shows: the replayed point, or the live game. */
function ledgerShown(live: GameState) {
  const ledger = live.ledger ?? [];
  const shown = replay.index !== null ? replayState(replay.index) ?? live : live;
  const entry = replay.index !== null ? ledger[replay.index] : ledger[ledger.length - 1];
  return { ledger, shown, entry };
}

function renderLedgerBoard(): string {
  if (!session) return '';
  const { shown, entry } = ledgerShown(session.state);
  const myBest = app.me !== null ? playerOutlooks(shown)[app.me]?.bestRolls ?? [] : [];
  const highlight = entry?.kind === 'roll' && entry.roll !== 7 ? entry.roll ?? null : null;
  return renderBoard(shown, { mode: 'view', selectedHex: null, highlightRoll: highlight, rotation: ui.rotation, tilt: ui.tilt, myBest });
}

function renderLedgerView(live: GameState, me: number | null): string {
  const { ledger, shown, entry } = ledgerShown(live);
  const word = isScrabble(live);
  const replayBar = canReplay()
    ? renderReplayBar({
      index: replay.index,
      total: ledger.length,
      playing: !!replay.playing,
      loading: replay.loading,
      error: replay.error,
      caption: entry ? entryText(entry, live.players) : 'Nothing has happened yet.',
      canRewind: canEdit(),
    })
    : '<p class="hint">Replay needs the sync server (play together on your network). The ledger still records everything.</p>';
  return `
    <main class="table ledger-view">
      <div class="col-board">
        <div class="board-wrap${word ? ' sb-wrap' : ''}">
          ${word ? scrabbleTools(ui.dim === '3d' && glOk) : ''}
          ${word ? (ui.dim === '3d' && glOk ? '<div class="board3d-slot"></div>' : renderScrabbleBoard(shown, { editable: false, rotation: ui.sbRotation }))
            : ui.dim === '3d' && glOk ? '<div class="board3d-slot"></div>' : renderLedgerBoard()}
          ${word ? '' : boardTools(ui.dim === '3d' && glOk)}
        </div>
        ${replayBar}
      </div>
      <div class="col-side">
        ${word ? renderScrabbleScoreboard(shown, me) : renderScoreboard(shown, { isGM: false, me })}
        ${renderLedgerList(live, { filter: ui.ledgerFilter, current: replay.index, canReplay: canReplay() })}
      </div>
    </main>`;
}

// ── Rolling ─────────────────────────────────────────────────────────────────

function doRoll(roll: number) {
  if (!session || !canEdit()) return;
  const { state: next, result } = applyRoll(session.state, roll);
  update(next);
  ui.result = result;
  ui.pendingRoll = null;
  ui.rollSeq++;
  freshRoll = true;
  if (roll === 7) {
    if (ui.mode !== 'robber') ui.prevMode = ui.mode;
    ui.mode = 'robber';
    ui.notice = 'Rolled 7 — tap a hex to move the robber.';
  }
}

// ── Forms ───────────────────────────────────────────────────────────────────

function setupExtras() {
  return { features: setup.features, map: setup.map, separateRed: ui.separateRed, game: setup.game };
}

function setSeparateRed(on: boolean) {
  ui.separateRed = on;
  local.set('separate-red', on ? 'on' : 'off');
}

/** Apply the random-map choices from the setup form to a brand-new game. */
function dealNewMap(state: GameState): GameState {
  if (!setup.map.random) return state;
  let next = state;
  if (setup.map.terrain) next = shuffleTerrain(next);
  if (setup.map.numbers) next = shuffleNumbers(next, { separateRed: ui.separateRed }).state;
  if (setup.map.harbors && setup.features.harbors) next = shuffleHarbors(next);
  return next;
}

function readSetupForm(form: HTMLFormElement) {
  const data = new FormData(form);
  const game = data.get('game');
  if (game === 'catan' || game === 'scrabble') setup.game = game;
  setup.layout = (data.get('layout') as LayoutId) ?? setup.layout;
  const def = LAYOUTS[setup.layout];
  const count = Number(data.get('count') ?? setup.count);
  for (let i = 0; i < setup.count; i++) {
    const name = data.get(`name${i}`);
    const color = data.get(`color${i}`);
    if (typeof name === 'string') setup.names[i] = name;
    if (typeof color === 'string') setup.colors[i] = color;
  }
  const pw = data.get('password');
  if (typeof pw === 'string') setup.joinPassword = pw;
  if (form.querySelector('input[name="roads"]')) {
    setup.features = { roads: data.has('roads'), harbors: data.has('harbors') };
  }
  if (form.querySelector('input[name="mapStart"]')) {
    const random = data.get('mapStart') === 'random';
    // The detail boxes only exist while Random is chosen; keep earlier choices otherwise.
    if (random && form.querySelector('input[name="randTerrain"]')) {
      setup.map = {
        random,
        terrain: data.has('randTerrain'),
        numbers: data.has('randNumbers'),
        harbors: form.querySelector('input[name="randHarbors"]') ? data.has('randHarbors') : setup.map.harbors,
      };
      setSeparateRed(data.has('separateRed'));
    } else setup.map = { ...setup.map, random };
  }
  setup.count = setup.game === 'scrabble'
    ? Math.min(Math.max(count, 2), MAX_SCRABBLE_PLAYERS)
    : Math.min(Math.max(count, def.minPlayers), def.maxPlayers);
}

function readPasswords(form: HTMLFormElement): { password: string; gmPassword: string } | string {
  const data = new FormData(form);
  const password = String(data.get('password') ?? '').trim();
  const gmPassword = String(data.get('gmPassword') ?? '').trim();
  if (!password || !gmPassword) return 'Fill in both passwords.';
  if (password === gmPassword) return "The game-master password must be different from the join password, or players could take control.";
  return { password, gmPassword };
}

/** Accepts a full invite link or a bare game code. */
function parseJoinInput(text: string): { id: string; key: string | null } | null {
  const t = text.trim();
  if (!t) return null;
  try {
    const url = new URL(t, location.href);
    const id = url.searchParams.get('game');
    if (id) return { id, key: new URLSearchParams(url.hash.slice(1)).get('key') };
  } catch {
    // not a URL: treat as a code
  }
  return /^[a-z0-9-]{1,40}$/i.test(t) ? { id: t.toLowerCase(), key: null } : null;
}

async function onSubmit(form: HTMLFormElement) {
  app.error = null;
  switch (form.id) {
    case 'setup-form': {
      readSetupForm(form);
      const players = Array.from({ length: setup.count }, (_, i) => ({
        name: setup.names[i]?.trim() || DEFAULT_NAMES[i],
        color: setup.colors[i],
      }));
      const created = setup.game === 'scrabble'
        ? addEntries(newScrabbleGame(players), [{ kind: 'created', text: `Scrabble game started for ${players.length} players` }])
        : addEntries(newGame(setup.layout, players, setup.features), [
          { kind: 'created', text: `New Catan game for ${players.length} players on the ${setup.layout === 'base' ? 'standard' : '5–6 player'} board` },
        ]);
      const fresh: Session = { state: setup.game === 'scrabble' ? created : withLedger(created, dealNewMap(created)), history: [], future: [] };

      if (!app.online) {
        session = fresh;
        persist();
      } else if (app.restarting && session) {
        // New game in place: same code and passwords; the old game stays one undo away.
        session = { state: fresh.state, history: [session.state], future: [] };
        persist();
        app.restarting = false;
      } else {
        const pw = readPasswords(form);
        if (typeof pw === 'string') {
          app.error = pw;
          return render();
        }
        try {
          const { id } = await api.createGame(pw.password, pw.gmPassword, fresh);
          saveCreds(id, { password: pw.password, gmPassword: pw.gmPassword, title: describeShort(fresh) });
          tabStore.set('just-created', id);
          location.href = `?game=${encodeURIComponent(id)}`;
        } catch (err) {
          app.error = (err as Error).message;
          render();
        }
        return;
      }
      Object.assign(ui, { mode: editModeFor(session!.state), result: null, selectedPlayer: 0, notice: null, pendingRoll: null, scrabble: newScrabbleUI() });
      if (ui.mode === 'map' && !isScrabble(session!.state)) selectHex(nextIncompleteHex(session!.state, -1));
      app.screen = 'game';
      return render();
    }

    case 'join-form': {
      const data = new FormData(form);
      const parsed = parseJoinInput(String(data.get('code') ?? ''));
      if (!parsed) {
        app.error = 'Paste the invite link, or type the game code.';
        return render();
      }
      const pw = String(data.get('password') ?? '').trim() || parsed.key;
      location.href = `?game=${encodeURIComponent(parsed.id)}${pw ? `#key=${encodeURIComponent(pw)}` : ''}`;
      return;
    }

    case 'password-form': {
      const pw = String(new FormData(form).get('password') ?? '').trim();
      if (!pw || !app.gameId) return;
      saveCreds(app.gameId, { password: pw });
      return connect();
    }

    case 'claim-form': {
      const pw = readPasswords(form);
      if (typeof pw === 'string' || !app.gameId) {
        app.error = typeof pw === 'string' ? pw : null;
        return render();
      }
      try {
        await api.claimGame(app.gameId, pw.password, pw.gmPassword);
        saveCreds(app.gameId, { password: pw.password, gmPassword: pw.gmPassword });
        tabStore.set('just-created', app.gameId);
        return connect();
      } catch (err) {
        app.error = (err as Error).message;
        return render();
      }
    }

    case 'gm-form': {
      const gmPassword = String(new FormData(form).get('gmPassword') ?? '');
      if (!app.gameId) return;
      try {
        await api.checkGm(app.gameId, gmPassword);
        saveCreds(app.gameId, { gmPassword });
        app.isGM = true;
        setGmPassword(gmPassword);
        if (session) ui.mode = editModeFor(session.state);
        app.screen = 'game';
      } catch (err) {
        app.error = (err as Error).message;
      }
      return render();
    }
  }
}

root.addEventListener('submit', (e) => {
  e.preventDefault();
  void onSubmit(e.target as HTMLFormElement);
});

root.addEventListener('change', (e) => {
  const el = e.target as HTMLElement;
  if (handleScrabbleChange(el, scrabbleCtx)) return;
  if (el.id === 'rotation-input' && session) {
    const input = el as HTMLInputElement;
    const value = Number(input.value);
    if (input.value.trim() !== '' && Number.isFinite(value) && setRotation(value)) redrawBoard();
    else input.value = String(ui.rotation); // e.g. 400 when already at 40°
    return;
  }
  if (el.id === 'sb-rotation-input') {
    const input = el as HTMLInputElement;
    if (input.value.trim() !== '' && Number.isFinite(Number(input.value))) setSbRotation(Number(input.value));
    applySbRotation();
    return;
  }
  if (el.dataset.change === 'setup') {
    readSetupForm(el.closest('form')!);
    render();
  } else if (el.dataset.change === 'distance' && session) {
    update(setAllowDistanceBreak(session.state, (el as HTMLInputElement).checked));
    ui.notice = null;
    render();
  } else if (el.dataset.change === 'feature' && session) {
    const feature = el.dataset.feature as Feature;
    const on = (el as HTMLInputElement).checked;
    update(setFeature(session.state, feature, on));
    if (!on && ui.mode === feature) ui.mode = 'build';
    ui.notice = on ? null : `${feature === 'roads' ? 'Roads' : 'Harbors'} hidden. They're kept, and come back when you turn this on again.`;
    render();
  } else if (el.dataset.change === 'end-winner' && ui.endGame) {
    const v = (el as HTMLInputElement).value;
    ui.endGame.winner = v === 'none' ? null : Number(v);
    render();
  } else if (el.dataset.change === 'replay-seek') {
    if (replay.playing) toggleReplayPlay();
    void showReplayAt(Number((el as HTMLInputElement).value));
  } else if (el.dataset.change === 'separate-red') {
    setSeparateRed((el as HTMLInputElement).checked);
  } else if (el.dataset.change === 'confirm-rolls') {
    ui.confirmRolls = (el as HTMLInputElement).checked;
    local.set('confirm-rolls', ui.confirmRolls ? 'on' : 'off');
    ui.pendingRoll = null;
    render();
  }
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

root.addEventListener('dblclick', (e) => {
  if (!(e.target as Element).closest('.tilt')) return;
  setTilt(0);
  const input = root.querySelector<HTMLInputElement>('#tilt-input');
  if (input) input.value = '0';
  const out = root.querySelector('#tilt-value');
  if (out) out.textContent = '0°';
  redrawBoard();
});

root.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (handleScrabbleInput(el, scrabbleCtx)) return;
  if (el.id === 'tilt-input') {
    setTilt(Number(el.value));
    const out = root.querySelector('#tilt-value');
    if (out) out.textContent = `${ui.tilt}°`;
    // Redraw just the board so the slider keeps the pointer while dragging.
    const svg = root.querySelector('.board');
    if (svg && session && ui.view !== 'ledger') {
      const myBest = app.me !== null ? playerOutlooks(session.state)[app.me]?.bestRolls ?? [] : [];
      svg.outerHTML = renderBoard(session.state, boardView(myBest));
    } else if (svg && session) {
      svg.outerHTML = renderLedgerBoard();
    }
    return;
  }
  if (el.id === 'roll-entry' && session) {
    el.value = el.value.replace(/\D/g, '').slice(0, 2);
    ui.rollEntry = el.value;
    root.querySelector('#roll-preview')!.innerHTML = renderRollPreview(el.value, session.state);
    return;
  }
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
  if (handleScrabbleKey(e, scrabbleCtx)) return;
  if (el.id === 'roll-entry' && session) {
    if (e.key === 'Enter') {
      e.preventDefault();
      const roll = parseRoll(ui.rollEntry ?? '');
      if (roll === null) {
        root.querySelector('#roll-preview')!.innerHTML = renderRollPreview(ui.rollEntry ?? '', session.state, true);
        return;
      }
      ui.rollEntry = null;
      doRoll(roll); // typing the number and pressing Enter is the confirmation
      render();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      ui.rollEntry = null;
      render();
    }
    return;
  }
  if (el.id === 'rotation-input' && e.key === 'Enter') {
    e.preventDefault();
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  if (!session || !canEdit() || ui.selectedHex === null || (el.id !== 'kb-terrain' && el.id !== 'kb-number')) return;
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
    if (!wasComplete && mapComplete(session.state)) ui.notice = mapDoneNotice(session.state);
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
      ui.notice = mapComplete(session.state) ? mapDoneNotice(session.state) : 'Back to the first hex.';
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

// Shortcuts outside text boxes: ⌘Z / ⇧⌘Z (Ctrl on Windows/Linux), Enter / Esc for a pending roll.
document.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  if (target.closest('input, textarea, select') || !session || !canEdit() || app.screen !== 'game') return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    session = e.shiftKey ? redo(session) : undo(session);
    persist();
    ui.result = null;
    render();
  } else if (mod && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    session = redo(session);
    persist();
    render();
  } else if (ui.pendingRoll !== null && e.key === 'Enter') {
    e.preventDefault();
    doRoll(ui.pendingRoll);
    render();
  } else if (ui.pendingRoll !== null && e.key === 'Escape') {
    ui.pendingRoll = null;
    render();
  } else if (ui.endGame && e.key === 'Escape') {
    ui.endGame = null;
    render();
  } else if (ui.showInvite && e.key === 'Escape') {
    ui.showInvite = false;
    render();
  } else if (/^[0-9]$/.test(e.key) && !mod && !e.altKey && ui.rollEntry === null && !ui.showInvite && !ui.endGame && gameStarted(session.state) && !gameEnded(session.state)) {
    // Start typing a roll: the entry box opens with this digit in it.
    e.preventDefault();
    ui.rollEntry = e.key;
    ui.pendingRoll = null;
    render();
  }
});

// ── Clicks ──────────────────────────────────────────────────────────────────

root.addEventListener('click', (e) => {
  const target = e.target as Element;
  const el = target.closest<HTMLElement | SVGElement>('[data-action]');
  if (!el) return;
  // Clicks inside a dialog shouldn't reach the backdrop that closes it.
  const stop = target.closest('[data-stop]');
  if (stop && el.contains(stop)) return;
  runAction(el.dataset);
});

type ActionData = { [key: string]: string | undefined };

const scrabbleCtx: ScrabbleContext = {
  root,
  ui,
  state: () => session?.state ?? null,
  update: (next) => update(next),
  render: () => render(),
  redraw3d: () => redraw3dScrabble(),
};

/** Everything a tap can do, keyed by data-action. The 3D board calls this too. */
function runAction(d: ActionData) {

  // Screens that don't need a game loaded.
  switch (d.action) {
    case 'go-create':
      app.error = null;
      app.restarting = false;
      setup.joinPassword = suggestPassword();
      app.screen = 'setup';
      return render();
    case 'be-player':
      app.me = d.player === 'none' ? null : Number(d.player);
      if (app.gameId) saveCreds(app.gameId, { playerIndex: app.me });
      app.screen = 'game';
      app.error = null;
      return render();
    case 'choose-who':
      app.error = null;
      app.screen = 'who';
      return render();
    case 'cancel-restart':
      app.restarting = false;
      app.screen = 'game';
      return render();
    case 'open-invite':
      ui.showInvite = true;
      return render();
    case 'close-invite':
      ui.showInvite = false;
      return render();
    case 'close-roll-entry':
      ui.rollEntry = null;
      return render();
    case 'copy-invite': {
      const input = root.querySelector<HTMLInputElement>('#invite-link');
      const button = root.querySelector<HTMLElement>('[data-action="copy-invite"]');
      if (input) void copyText(input).then((ok) => { if (button) button.textContent = ok ? 'Copied ✓' : 'Select & copy'; });
      return;
    }
    case 'view':
      ui.view = d.view === 'stats' || d.view === 'ledger' ? d.view : 'table';
      if (ui.view !== 'ledger') stopReplay();
      window.scrollTo({ top: 0 });
      return render();
    case 'ledger-filter':
      ui.ledgerFilter = d.filter === 'all' || d.filter === 'rolls' || d.filter === 'plays' ? d.filter : Number(d.filter);
      return render();
    case 'ledger-jump':
      return void showReplayAt(Number(d.index));
    case 'replay-live':
      stopReplay();
      return render();
    case 'replay-play':
      return toggleReplayPlay();
    case 'replay-step': {
      if (!session) return;
      const last = (session.state.ledger?.length ?? 0) - 1;
      const at = replay.index ?? last;
      const to = d.to === 'first' ? 0 : d.to === 'last' ? last : d.to === 'prev' ? at - 1 : at + 1;
      if (replay.playing) toggleReplayPlay();
      return void showReplayAt(Math.max(0, Math.min(last, to)));
    }
    case 'replay-rewind':
      return void rewindToReplay();
    case 'sb-rotate':
      setSbRotation((ui.sbRotation ?? 0) + (Number(d.dir) === -1 ? -90 : 90));
      return applySbRotation();
    case 'rotate':
      setRotation(ui.rotation + (Number(d.dir) === -1 ? -ROTATE_STEP : ROTATE_STEP));
      return redrawBoard();
    case 'dim':
      ui.dim = d.dim === '3d' && glOk ? '3d' : '2d';
      local.set('view3d', ui.dim);
      return render();
    case 'reset-3d':
      local.remove('camera3d');
      if (session && isScrabble(session.state)) scrabble3d?.resetView(ui.sbRotation ?? 0);
      else board3d?.resetView(ui.rotation);
      return;
  }

  if (!session || !canEdit()) return;
  const state = session.state;
  ui.notice = null;
  // Once the game has ended only undo/redo (to reopen it) and starting afresh still work.
  if (gameEnded(state) && !['undo', 'redo', 'new-game', 'open-invite'].includes(d.action ?? '')) return;
  if (d.action?.startsWith('sb-')) {
    handleScrabbleAction(d, scrabbleCtx);
    return;
  }

  switch (d.action) {
    case 'open-end-game':
      if (!gameStarted(state)) break;
      if (isScrabble(state)) return void handleScrabbleAction({ action: 'sb-open-end' }, scrabbleCtx);
      ui.endGame = { winner: suggestedWinner(state) };
      ui.pendingRoll = null;
      break;
    case 'close-end-game':
      ui.endGame = null;
      break;
    case 'confirm-end-game':
      if (!ui.endGame) break;
      update(endGame(state, ui.endGame.winner));
      ui.endGame = null;
      ui.rollEntry = null;
      ui.result = null;
      break;

    case 'undo':
      session = undo(session);
      persist();
      ui.result = null;
      break;

    case 'redo':
      session = redo(session);
      persist();
      break;

    case 'new-game':
      setup.game = state.game ?? 'catan';
      setup.layout = state.layout;
      setup.count = state.players.length;
      state.players.forEach((p, i) => { setup.names[i] = p.name; setup.colors[i] = p.color; });
      if (app.online) {
        app.restarting = true;
      } else {
        if (!confirm('Start a new game? The current board will be cleared.')) return;
        session = null;
        persist();
      }
      ui.result = null;
      app.error = null;
      app.screen = 'setup';
      break;

    case 'mode':
      ui.mode = d.mode as Mode;
      if (ui.mode === 'map') selectHex(ui.selectedHex ?? nextIncompleteHex(state, -1));
      break;

    case 'select-player':
      ui.selectedPlayer = Number(d.player);
      break;

    case 'select-harbor':
      ui.harborKind = d.kind as HarborKind;
      break;

    case 'start-game':
      if (!mapComplete(state)) break;
      update(startGame(state));
      ui.mode = 'build';
      ui.selectedHex = null;
      ui.notice = 'Game on! You can still edit the map until the first build.';
      break;

    case 'shuffle': {
      if (mapLocked(state)) break;
      const opts = { separateRed: ui.separateRed };
      const r = d.what === 'terrain' ? { state: shuffleTerrain(state), redsTouch: false }
        : d.what === 'numbers' ? shuffleNumbers(state, opts)
        : d.what === 'harbors' ? { state: shuffleHarbors(state), redsTouch: false }
        : shuffleMap(state, opts);
      update(r.state);
      ui.notice = r.redsTouch
        ? "Shuffled, but some 6s and 8s still touch. Shuffle again, or Undo to go back."
        : `Shuffled ${d.what === 'both' ? 'terrain and numbers' : d.what}. Undo to go back.`;
      if (ui.selectedHex !== null) selectHex(ui.selectedHex); // refresh the keyboard entry boxes
      break;
    }

    case 'edge': {
      const key = d.key!;
      if (ui.mode === 'roads') {
        update(state.roads?.[key] === ui.selectedPlayer ? removeRoad(state, key) : placeRoad(state, key, ui.selectedPlayer));
      } else if (ui.mode === 'map') update(toggleHarbor(state, key, ui.harborKind));
      else if (ui.mode === 'remove') update(removeRoad(state, key));
      noteLock(state);
      break;
    }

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
      } else if (ui.mode === 'remove') update(removeBuilding(state, d.key!));
      noteLock(state);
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
      if (ui.selectedHex === null) ui.notice = mapDoneNotice(session.state);
      break;

    case 'award': {
      const kind = d.kind as AwardKind;
      const player = Number(d.player);
      update(setAward(state, kind, (state.awards?.[kind] ?? null) === player ? null : player));
      break;
    }

    case 'restore-backup': {
      const backup = loadBackup();
      if (!backup) { ui.backup = null; break; }
      if (!confirm(`Replace the current game with this device's backup (${describe(backup)}) on every connected device?`)) return;
      // Undo stays available: the game being replaced becomes the previous step.
      session = { state: backup.state, history: [...backup.history, session.state].slice(-50), future: [] };
      persist();
      ui.backup = null;
      ui.result = null;
      break;
    }

    case 'dismiss-backup':
      ui.backup = null;
      break;

    case 'entry-mode':
      ui.entryFields = d.fields as EntryFields;
      local.set('entry-fields', ui.entryFields);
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
      if (ui.confirmRolls) ui.pendingRoll = ui.pendingRoll === roll ? null : roll;
      else doRoll(roll);
      break;
    }

    case 'confirm-roll':
      if (ui.pendingRoll !== null) doRoll(ui.pendingRoll);
      break;

    case 'cancel-roll':
      ui.pendingRoll = null;
      break;

    default:
      return;
  }
  render();
}

void boot();
