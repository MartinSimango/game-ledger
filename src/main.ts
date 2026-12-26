import './style.css';
import { normalizeDegrees } from './board/geometry';
import { LAYOUTS } from './board/layouts';
import {
  applyRoll,
  type AwardKind,
  canRedo,
  canUndo,
  clearHex,
  commit,
  moveRobber,
  newGame,
  placeBuilding,
  redo,
  removeBuilding,
  type Session,
  setAward,
  setAllowDistanceBreak,
  setHexNumber,
  setHexTerrain,
  undo,
  violatesDistance,
} from './engine/actions';
import { applyHexEntry, type EntryFields, entryIsPending, hexEntryText, parseTerrainKey } from './engine/entry';
import { emptyHand, type ProductionResult } from './engine/production';
import { playerOutlooks } from './engine/stats';
import { forgetGmPassword, type GameCreds, getCreds, knownGames, saveCreds, suggestPassword } from './identity';
import * as api from './net/api';
import { loadBackup, loadSession, saveBackup, saveSession } from './storage';
import { connectGame, pushSession, setGmPassword, type SyncStatus } from './sync';
import type { GameState, LayoutId, RollEntry, Terrain } from './types';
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
  renderSyncStatus,
  renderToolbar,
  terrainPreview,
  type UIState,
} from './ui/panels';
import { renderScoreboard } from './ui/scoreboard';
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
const setup = { layout: 'base' as LayoutId, count: 4, names: [...DEFAULT_NAMES], colors: [...PLAYER_COLORS], joinPassword: suggestPassword() };
const ui: UIState = {
  mode: 'map',
  prevMode: 'build',
  selectedPlayer: 0,
  selectedHex: null,
  result: null,
  rollSeq: 0,
  notice: null,
  pendingRoll: null,
  confirmRolls: localStorage.getItem('settlers-counter/confirm-rolls') !== 'off',
  showInvite: false,
  backup: null,
  view: 'table',
  rotation: loadRotation(),
  entryFields: ((localStorage.getItem('settlers-counter/entry-fields') ?? localStorage.getItem('roll-ledger/entry-fields')) as EntryFields | null) ?? 'both',
  focus: null,
  entryStatus: null,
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

/** Start editing where it makes sense: entering the map until it's complete, then building. */
function editModeFor(state: GameState): Mode {
  return mapComplete(state) ? 'build' : 'map';
}

// ── Saving ──────────────────────────────────────────────────────────────────

function update(next: GameState) {
  if (!session || !canEdit() || next === session.state) return;
  session = commit(session, next);
  persist();
}

/** Device-only games save locally; online games are saved on the server (game master only). */
function persist() {
  if (app.online) pushSession(session);
  else saveSession(session);
}

function describeShort(s: Session | null): string {
  if (!s) return 'not set up yet';
  return `${s.state.players.length} players · ${s.state.hexes.length} hexes`;
}

function describe(s: Session): string {
  const st = s.state;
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

  if (sessionStorage.getItem('settlers-counter/just-created') === id) {
    sessionStorage.removeItem('settlers-counter/just-created');
    ui.showInvite = true;
  }
  app.screen = !app.isGM && creds.playerIndex === undefined ? 'who' : 'game';
  app.error = null;
  render();
}

// ── Render ──────────────────────────────────────────────────────────────────

function render() {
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
        ? { joinPassword: app.restarting ? undefined : setup.joinPassword, restart: app.restarting, error: app.error }
        : { error: app.error });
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
    })}
    ${ui.backup && app.isGM ? renderBackupBanner(ui.backup) : ''}`;

  if (!session) {
    root.innerHTML = `${header}<main class="setup"><div class="setup-card"><h1>Waiting…</h1><p class="lede">The game master hasn't set up the board yet.</p></div></main>`;
    return;
  }
  const state = session.state;
  if (ui.view === 'stats') {
    root.innerHTML = header + renderStats(state, me);
    return;
  }
  const myBest = me !== null ? playerOutlooks(state)[me]?.bestRolls ?? [] : [];
  const edit = canEdit();
  root.innerHTML = `
    ${header}
    <main class="table ${freshRoll ? 'fresh' : ''} ${edit && ui.mode === 'map' ? 'editing' : ''}">
      <div class="col-board">
        <div class="board-wrap">
          ${renderBoard(state, boardView(myBest))}
          <div class="board-tools">
            <button data-action="rotate" data-dir="-1" aria-label="Turn the board ${ROTATE_STEP}° anticlockwise" title="Turn ${ROTATE_STEP}° anticlockwise">↺</button>
            <label class="angle" title="Type an angle and press Enter">
              <input id="rotation-input" type="number" inputmode="decimal" step="1" value="${ui.rotation}" aria-label="Board rotation in degrees"/><span>°</span>
            </label>
            <button data-action="rotate" data-dir="1" aria-label="Turn the board ${ROTATE_STEP}° clockwise" title="Turn ${ROTATE_STEP}° clockwise">↻</button>
          </div>
        </div>
        ${edit ? renderToolbar(state, ui) : viewerNote(myBest)}
        ${edit && ui.mode === 'map' ? renderMapEditor(state, ui) : ''}
      </div>
      <div class="col-side">
        ${edit ? renderDicePad(ui.result?.roll ?? null, ui.pendingRoll, ui.confirmRolls) : ''}
        ${renderResult(state, ui, me, myBest, edit) || (edit ? '' : '<section class="panel waiting"><p class="muted">Waiting for the next roll…</p></section>')}
        ${renderScoreboard(state, { isGM: edit, me })}
        ${renderLog(state)}
      </div>
    </main>
    ${ui.showInvite && app.isGM && app.gameId && app.creds ? renderInvite(currentInviteLink(), app.gameId, app.creds.password, !app.lanUrl && isLocalhost()) : ''}`;
  freshRoll = false;
  animateSpin();
  if (ui.showInvite) void fillQr(currentInviteLink());
  if (ui.focus) {
    const input = root.querySelector<HTMLInputElement>(`#kb-${ui.focus}`);
    input?.focus();
    input?.select();
    ui.focus = null;
  }
}

function viewerNote(myBest: number[]): string {
  const best = myBest.length ? ` Your best ${myBest.length === 1 ? 'number is' : 'numbers are'} <b>${myBest.join(' and ')}</b>, ringed in gold.` : '';
  return `<p class="hint">${ui.notice ? `<strong>${escapeHtml(ui.notice)}</strong> ` : ''}Only the game master can change the board.${best}</p>`;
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
    mode: canEdit() ? ui.mode : 'view',
    selectedHex: canEdit() && ui.mode === 'map' ? ui.selectedHex : null,
    highlightRoll: highlight,
    rotation: ui.rotation,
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
  if (!svg || !session) return render();
  const myBest = app.me !== null ? playerOutlooks(session.state)[app.me]?.bestRolls ?? [] : [];
  svg.outerHTML = renderBoard(session.state, boardView(myBest));
  animateSpin();
  const input = root.querySelector<HTMLInputElement>('#rotation-input');
  if (input) input.value = String(ui.rotation);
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
  const pw = data.get('password');
  if (typeof pw === 'string') setup.joinPassword = pw;
  setup.count = Math.min(Math.max(count, def.minPlayers), def.maxPlayers);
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
      const fresh: Session = { state: newGame(setup.layout, players), history: [], future: [] };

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
          sessionStorage.setItem('settlers-counter/just-created', id);
          location.href = `?game=${encodeURIComponent(id)}`;
        } catch (err) {
          app.error = (err as Error).message;
          render();
        }
        return;
      }
      Object.assign(ui, { mode: 'map', result: null, selectedPlayer: 0, notice: null, pendingRoll: null });
      selectHex(0);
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
        sessionStorage.setItem('settlers-counter/just-created', app.gameId);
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
  } else if (el.dataset.change === 'confirm-rolls') {
    ui.confirmRolls = (el as HTMLInputElement).checked;
    localStorage.setItem('settlers-counter/confirm-rolls', ui.confirmRolls ? 'on' : 'off');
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
  } else if (ui.showInvite && e.key === 'Escape') {
    ui.showInvite = false;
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
  const d = el.dataset;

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
    case 'copy-invite': {
      const input = root.querySelector<HTMLInputElement>('#invite-link');
      if (input) void copyText(input).then((ok) => { (el as HTMLElement).textContent = ok ? 'Copied ✓' : 'Select & copy'; });
      return;
    }
    case 'view':
      ui.view = d.view === 'stats' ? 'stats' : 'table';
      window.scrollTo({ top: 0 });
      return render();
    case 'rotate':
      setRotation(ui.rotation + (Number(d.dir) === -1 ? -ROTATE_STEP : ROTATE_STEP));
      return redrawBoard();
  }

  if (!session || !canEdit()) return;
  const state = session.state;
  ui.notice = null;

  switch (d.action) {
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
});

void boot();
