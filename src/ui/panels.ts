import { LAYOUTS } from '../board/layouts';
import { type EntryFields, hexEntryText, parseTerrainKey, TERRAIN_HOTKEY } from '../engine/entry';
import { buildBoard } from '../board/geometry';
import { handTotal, type ProductionResult } from '../engine/production';
import { featureOn, gameStarted, mapComplete, mapLocked } from '../engine/actions';
import { HARBOR_COUNTS, HARBOR_KINDS } from '../engine/harbors';
import { RESOURCES, TERRAINS, type Feature, type GameKind, type GameState, type Hand, type HarborKind, type LayoutId, type Member } from '../types';
import { GAME_NAMES } from '../games';
import { harborLabel, type Mode } from './board';
import type { LedgerFilter } from './ledger';
import type { ScrabbleUI } from './scrabble';
import { passwordFields } from './home';
import { DEFAULT_NAMES, escapeHtml, pips, PLAYER_COLORS, resIcon, resLabel, TERRAIN_STYLE } from './theme';

export interface UIState {
  /** Scrabble board rotation on this device (degrees). */
  sbRotation?: number;
  /** Scrabble: the word being typed and the end-of-game box. */
  scrabble?: ScrabbleUI;
  mode: Mode;
  /** Mode to return to after moving the robber on a 7. */
  prevMode: Mode;
  selectedPlayer: number;
  /** Harbor kind placed by the next coastal tap (Harbors mode). */
  harborKind: HarborKind;
  selectedHex: number | null;
  result: ProductionResult | null;
  /** Bumped on each roll so the result animation replays. */
  rollSeq: number;
  notice: string | null;
  /** A tapped number waiting for the game master to confirm it. */
  pendingRoll: number | null;
  /** Typed roll in the keyboard entry modal (null = closed). */
  rollEntry: string | null;
  /** End-game confirmation open, with the winner picked so far. */
  endGame: { winner: number | null } | null;
  /** Random maps keep 6s and 8s apart (per device). */
  separateRed: boolean;
  /** Whether rolls need confirming before they pay out (per device). */
  confirmRolls: boolean;
  /** Invite panel open (game master). */
  showInvite: boolean;
  /** Which screen this device shows (not synced). */
  view: 'table' | 'stats' | 'ledger' | 'view';
  /** Ledger tab: which entries to list. */
  ledgerFilter: LedgerFilter;
  /** Board rotation in 60° steps, so it matches this person's side of the table (not synced). */
  rotation: number;
  /** Board tilt in degrees, so its angles match the view from this person's seat (not synced). */
  tilt: number;
  /** Flat board or 3D (per device). */
  dim: '2d' | '3d';
  /** Set when a different game from another device replaced this device's game (description of the backup). */
  backup: string | null;
  /** Keyboard map entry: type letters, numbers, or both. */
  entryFields: EntryFields;
  /** Keyboard map entry: which field to focus after the next render. */
  focus: 'terrain' | 'number' | null;
  /** Status line under the keyboard entry fields. */
  entryStatus: { kind: 'error' | 'saved'; text: string } | null;
}

const NUMBERS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];

// ── Setup ──────────────────────────────────────────────────────────────────

export interface SetupOptions {
  /** Online: show join / game-master password fields, pre-filled with this join password. */
  joinPassword?: string;
  /** Restarting an existing online game keeps its code and passwords. */
  restart?: boolean;
  error?: string | null;
  /** Optional parts ticked for the new game. */
  features?: Record<Feature, boolean>;
  /** How the new game's map starts. */
  map?: MapStart;
  separateRed?: boolean;
  /** Which game is being set up (missing = the hex-tile game). */
  game?: GameKind;
  /** Groups this device runs (or its own device group, offline): history and permanent players. */
  groups?: { id: string; name: string; open?: boolean }[];
  /** Leave both passwords out: anyone who knows the game code can join. */
  noPasswords?: boolean;
  /** The group the new game belongs to (null/undefined = none). */
  groupId?: string | null;
  /** Name of that group, when it is fixed (restarting a game keeps its group). */
  lockedGroup?: string;
  /** Permanent players of the chosen group, and which one sits in each seat (null = a guest). */
  members?: Member[];
  memberIds?: (string | null)[];
}

export interface MapStart {
  random: boolean;
  terrain: boolean;
  numbers: boolean;
  harbors: boolean;
}

export const SCRABBLE_PLAYERS = { min: 2, max: 4 };

function gamePicker(game: GameKind): string {
  const tile = (id: GameKind, icon: string, name: string, blurb: string) => `
    <label class="radio-tile game-tile ${id === game ? 'on' : ''}">
      <input type="radio" name="game" value="${id}" ${id === game ? 'checked' : ''} data-change="setup"/>
      <span class="game-icon" aria-hidden="true">${icon}</span>
      <b>${name}</b>
      <small>${blurb}</small>
    </label>`;
  return `
        <fieldset class="game-pick">
          <legend>Game</legend>
          <div class="game-tiles">
            ${tile('catan', '⬢', GAME_NAMES.catan, 'Hex-tile settling: rolls, builds, roads, harbors')}
            ${tile('scrabble', '🔤', GAME_NAMES.scrabble, 'Words on the board, scored for you')}
          </div>
        </fieldset>`;
}

export function renderSetup(layout: LayoutId, count: number, names: string[], colors: string[], opts: SetupOptions = {}): string {
  const game: GameKind = opts.game ?? 'catan';
  const scrabble = game === 'scrabble';
  const def = LAYOUTS[layout];
  const [minPlayers, maxPlayers] = scrabble ? [SCRABBLE_PLAYERS.min, SCRABBLE_PLAYERS.max] : [def.minPlayers, def.maxPlayers];
  const shown = Math.min(Math.max(count, minPlayers), maxPlayers);
  const pickable = (opts.members ?? []).filter((m) => !m.archived);
  const hasGroup = !!opts.groupId;
  const taken = new Set((opts.memberIds ?? []).slice(0, shown).filter((x): x is string => !!x));
  const rows = Array.from({ length: shown }, (_, i) => {
    const mine = opts.memberIds?.[i] ?? null;
    const guestName = (names[i] ?? '').trim();
    return `
    <div class="player-row-wrap" style="--i:${i}">
      <label class="player-row">
        <input type="color" name="color${i}" value="${colors[i] ?? PLAYER_COLORS[i]}" ${mine ? 'disabled' : ''} aria-label="Player ${i + 1} colour"/>
        <input type="text" name="name${i}" value="${escapeHtml(names[i] ?? DEFAULT_NAMES[i])}" maxlength="16" ${mine ? 'readonly' : ''} aria-label="Player ${i + 1} name"/>
      </label>
      ${hasGroup ? `<div class="member-pick">
        ${pickable.length ? `<select name="member${i}" data-change="setup" aria-label="Player ${i + 1} is">
          <option value="">Guest</option>
          ${pickable.map((m) => `<option value="${escapeHtml(m.id)}" ${mine === m.id ? 'selected' : ''} ${taken.has(m.id) && mine !== m.id ? 'disabled' : ''}>${escapeHtml(m.name)}</option>`).join('')}
        </select>` : ''}
        ${!mine && guestName ? `<button type="button" class="link-btn" data-action="member-from-setup" data-index="${i}" title="Add ${escapeHtml(guestName)} to your permanent players">☆ Save as permanent</button>` : ''}
      </div>` : ''}
    </div>`;
  }).join('');
  const chosenGroup = opts.groups?.find((g) => g.id === opts.groupId);
  const groupFieldset = opts.lockedGroup
    ? `<fieldset class="group-pick"><legend>Group</legend><p class="hint-dark">Playing in <b>${escapeHtml(opts.lockedGroup)}</b>.</p></fieldset>`
    : opts.restart
      ? ''
      : `<fieldset class="group-pick"><legend>Group</legend>
          ${opts.groups?.length ? `<select name="group" data-change="setup" aria-label="Group">
            <option value="">No group, just this game</option>
            ${opts.groups.map((g) => `<option value="${escapeHtml(g.id)}" ${opts.groupId === g.id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`).join('')}
          </select>
          <p class="hint-dark">${opts.groupId === 'local'
    ? 'Its finished games and permanent players are kept on this device. <a href="?group=local">Open them →</a>'
    : opts.groupId ? 'Its finished games are kept in the group, and you can pick its permanent players below.' : 'Pick a group to keep this game in its history and use permanent players.'}</p>`
    : '<p class="hint-dark">Create a group on the home screen to keep a history of finished games and permanent players with stats.</p>'}
        </fieldset>`;
  const passwords = opts.joinPassword === undefined ? '' : chosenGroup?.open
    ? '<fieldset><legend>Passwords</legend><p class="hint-dark">This group has no password, so neither does the game: anyone who knows the game code can join.</p></fieldset>'
    : `<fieldset><legend>Passwords</legend>
        ${opts.groupId ? '' : `<label class="check-tile no-pw"><input type="checkbox" name="noPasswords" data-change="setup" ${opts.noPasswords ? 'checked' : ''}/> No passwords <span>anyone who knows the game code can join. Fine at your own table</span></label>`}
        ${!opts.groupId && opts.noPasswords
    ? '<p class="hint-dark">Players join with the invite link or the game code. You’re the game master on this phone or computer.</p>'
    : `<div class="stack">${passwordFields(opts.joinPassword, !opts.groupId)}</div>${opts.groupId ? '<p class="hint-dark">The group’s game-master password runs this game.</p>' : ''}`}
      </fieldset>`;

  const countOpts = Array.from({ length: maxPlayers - minPlayers + 1 }, (_, k) => minPlayers + k)
    .map((n) => `<option value="${n}" ${n === shown ? 'selected' : ''}>${n} players</option>`).join('');

  const catanOnly = `
        <fieldset class="layout-pick">
          <legend>Board</legend>
          ${(Object.keys(LAYOUTS) as LayoutId[]).map((id) => `
            <label class="radio-tile ${id === layout ? 'on' : ''}">
              <input type="radio" name="layout" value="${id}" ${id === layout ? 'checked' : ''} data-change="setup"/>
              <span class="mini-board">${miniBoard(LAYOUTS[id].rows)}</span>
              <span>${LAYOUTS[id].label}</span>
            </label>`).join('')}
        </fieldset>`;
  const alsoTrack = `
        <fieldset>
          <legend>Also track</legend>
          <div class="feature-picks">
            <label class="check-tile"><input type="checkbox" name="roads" data-change="setup" ${opts.features?.roads !== false ? 'checked' : ''}/> 🛣️ Roads <span>longest road counted for you</span></label>
            <label class="check-tile"><input type="checkbox" name="harbors" data-change="setup" ${opts.features?.harbors !== false ? 'checked' : ''}/> ⚓ Harbors <span>see who can trade where</span></label>
          </div>
        </fieldset>`;

  return `
  <main class="setup">
    <div class="setup-card">
      <button type="button" class="back-link" data-action="back">← Back</button>
      <p class="eyebrow">New game</p>
      <h1>Game Ledger</h1>
      <p class="lede">${scrabble
        ? 'Play on your real board with your own tiles. Every word is written down and scored for you, so nobody argues about the total.'
        : 'Play on your real board with real dice and cards. Every roll, build and payout is written down, so nothing at the table gets missed or miscounted.'}</p>
      <form id="setup-form">
        ${gamePicker(game)}
        ${groupFieldset}
        ${scrabble ? '' : catanOnly}
        <fieldset>
          <legend>Players</legend>
          <select name="count" data-change="setup">${countOpts}</select>
          <div class="player-rows">${rows}</div>
        </fieldset>
        ${scrabble ? '' : alsoTrack}
        ${scrabble ? '' : renderMapStart(opts)}
        ${passwords}
        ${opts.error ? `<p class="form-error" role="alert">${escapeHtml(opts.error)}</p>` : ''}
        <button type="submit" class="btn primary big">${opts.restart ? 'Start the new game →' : scrabble ? 'Start the game →' : 'Lay out the board →'}</button>
        ${opts.restart ? '<p class="hint-dark">Same game code and passwords, so everyone stays connected.</p><button type="button" class="btn ghost-dark" data-action="cancel-restart">Cancel</button>' : ''}
      </form>
      <p class="fineprint">Unofficial fan tool for games like CATAN and Scrabble. Not affiliated with CATAN GmbH, Hasbro or Mattel. <a href="https://github.com/MartinSimango/game-ledger" target="_blank" rel="noopener">Source on GitHub</a> · MIT</p>
    </div>
  </main>`;
}

function renderMapStart(opts: SetupOptions): string {
  const m = opts.map ?? { random: false, terrain: true, numbers: true, harbors: true };
  const harborsOn = opts.features?.harbors !== false;
  return `
        <fieldset>
          <legend>Map</legend>
          <div class="map-start" role="radiogroup">
            <label class="check-tile"><input type="radio" name="mapStart" value="blank" data-change="setup" ${m.random ? '' : 'checked'}/> Blank <span>copy your table in</span></label>
            <label class="check-tile"><input type="radio" name="mapStart" value="random" data-change="setup" ${m.random ? 'checked' : ''}/> 🎲 Random <span>dealt from the real set of tiles</span></label>
          </div>
          ${m.random ? `
          <div class="random-picks">
            <label><input type="checkbox" name="randTerrain" data-change="setup" ${m.terrain ? 'checked' : ''}/> Terrain</label>
            <label><input type="checkbox" name="randNumbers" data-change="setup" ${m.numbers ? 'checked' : ''}/> Numbers</label>
            ${harborsOn ? `<label><input type="checkbox" name="randHarbors" data-change="setup" ${m.harbors ? 'checked' : ''}/> Harbors</label>` : ''}
            <label class="red-rule"><input type="checkbox" name="separateRed" data-change="setup" ${opts.separateRed !== false ? 'checked' : ''}/> Keep <b class="red">6</b> &amp; <b class="red">8</b> apart</label>
          </div>` : ''}
        </fieldset>`;
}

function miniBoard(rows: number[]): string {
  const max = Math.max(...rows);
  return rows.map((n) => `<i style="--n:${n};--max:${max}">${'⬢'.repeat(n)}</i>`).join('');
}

// ── Main screen ────────────────────────────────────────────────────────────

export function renderSyncStatus(status: 'local' | 'connecting' | 'live', clients: number): string {
  const label = status === 'live'
    ? `Live · ${clients} ${clients === 1 ? 'device' : 'devices'}`
    : status === 'connecting' ? 'Reconnecting…' : 'Saved in this browser';
  const title = status === 'local'
    ? 'No sync server here, so the game is saved on this device only.'
    : 'Changes are shared with every device connected to this address.';
  return `<span id="sync-status" class="sync sync-${status}" title="${title}" role="status">${label}</span>`;
}

export function renderBackupBanner(description: string): string {
  return `
  <div class="banner" role="alert">
    <p><b>Another device's game replaced the one saved here</b> (${escapeHtml(description)}). This device's game has been kept as a backup.</p>
    <div class="banner-actions">
      <button class="btn small primary" data-action="restore-backup">Use this device's game for everyone</button>
      <button class="btn small ghost" data-action="dismiss-backup">Keep the shared game</button>
    </div>
  </div>`;
}

export interface HeaderOptions {
  canUndo: boolean;
  canRedo: boolean;
  /** Can change the game (game master, or anyone when playing on one device). */
  canEdit: boolean;
  /** Online game: show identity chip and (for the GM) the invite button. */
  online: boolean;
  isGM: boolean;
  meLabel: string | null;
  meColor: string | null;
  syncStatus: string;
  view: 'table' | 'stats' | 'ledger' | 'view';
  /** Game master: the game is running, so it can be ended. */
  canEnd?: boolean;
  /** Which game is being played, shown next to the app name. */
  gameName?: string;
  /** The game is over: it can't be changed any more (no undo, redo or ending it again). */
  ended?: boolean;
  /** A finished game kept in a group's history: nothing can be started from it. */
  archived?: boolean;
  /** Where this game's group history lives, for the game master. */
  historyHref?: string | null;
}

export function renderHeader(o: HeaderOptions): string {
  const who = o.online
    ? `<button class="me-chip" data-action="choose-who" title="Change who you are">
        ${o.meColor ? `<span class="swatch" style="--c:${o.meColor}"></span>` : o.isGM ? '👑' : '👀'}
        ${escapeHtml(o.meLabel ?? 'Watching')}${o.isGM && o.meColor ? ' <em>GM</em>' : ''}
      </button>`
    : '';
  return `
  <header class="topbar">
    <h1><a href="./?home" class="home-link" data-action="minimise" title="Back to your groups. The game keeps going and you can resume it">Game Ledger</a></h1>
    ${o.gameName ? `<span class="game-chip" title="The game being played">${escapeHtml(o.gameName)}</span>` : ''}
    ${o.syncStatus}
    <nav class="views" role="tablist" aria-label="Screen">
      <button class="${o.view === 'table' ? 'on' : ''}" data-action="view" data-view="table" role="tab" aria-selected="${o.view === 'table'}">Table</button>
      <button class="${o.view === 'stats' ? 'on' : ''}" data-action="view" data-view="stats" role="tab" aria-selected="${o.view === 'stats'}">Stats</button>
      <button class="${o.view === 'ledger' ? 'on' : ''}" data-action="view" data-view="ledger" role="tab" aria-selected="${o.view === 'ledger'}">Ledger</button>
      <button class="${o.view === 'view' ? 'on' : ''}" data-action="view" data-view="view" role="tab" aria-selected="${o.view === 'view'}" title="Turn the board, tilt it, or switch to 3D (this device only)">View</button>
    </nav>
    <div class="topbar-actions">
      <button class="btn ghost" data-action="minimise" title="Back to the start screen. The game keeps going: resume it from there">← Back</button>
      ${who}
      ${o.historyHref ? `<a class="btn ghost" href="${escapeHtml(o.historyHref)}" title="Past games, players and stats">History</a>` : ''}
      ${o.canEdit ? `
        ${o.ended ? '' : `<button class="btn ghost" data-action="undo" ${o.canUndo ? '' : 'disabled'} title="Undo (⌘Z)">↶ Undo</button>
        <button class="btn ghost" data-action="redo" ${o.canRedo ? '' : 'disabled'} title="Redo (⇧⌘Z)">↷ Redo</button>`}
        ${o.isGM && o.online && !o.ended ? '<button class="btn ghost" data-action="open-invite">Invite</button>' : ''}
        ${o.canEnd && !o.ended ? '<button class="btn ghost" data-action="open-end-game">End game</button>' : ''}
        ${o.archived ? '' : '<button class="btn ghost" data-action="new-game">New game</button>'}` : ''}
    </div>
  </header>`;
}

export function renderToolbar(state: GameState, ui: UIState): string {
  const roads = featureOn(state, 'roads');
  const harbors = featureOn(state, 'harbors');
  const started = gameStarted(state);
  const locked = mapLocked(state);
  const mapHint = !started
    ? `Set up the board${harbors ? ' and harbors' : ''}, then press Start game`
    : 'Tap a hex to change it · you can edit the map until the first build';
  const modes: [Mode, string, string][] = [
    ...(locked ? [] : [['map', 'Edit map', mapHint] as [Mode, string, string]]),
    ...(started ? [
      ['build', 'Build', 'Tap a corner: empty → settlement, settlement → city'],
      ...(roads ? [['roads', 'Roads', 'Tap an edge to lay a road for the chosen player · tap a road to take it away'] as [Mode, string, string]] : []),
      ['remove', 'Remove', roads ? 'Tap a building (city → settlement → gone) or a road' : 'Tap a building: city → settlement → gone'],
      ['robber', 'Robber', 'Tap a hex to move the robber'],
    ] as [Mode, string, string][] : []),
  ];
  const hint = (modes.find(([m]) => m === ui.mode) ?? modes[0])[2];
  const playerChips = `<div class="player-chips" role="radiogroup" aria-label="${ui.mode === 'roads' ? 'Roads for' : 'Building for'}">
        ${state.players.map((p, i) => `
          <button class="chip ${i === ui.selectedPlayer ? 'on' : ''}" data-action="select-player" data-player="${i}" role="radio" aria-checked="${i === ui.selectedPlayer}">
            <span class="swatch" style="--c:${p.color}"></span>${escapeHtml(p.name)}
          </button>`).join('')}
      </div>`;
  let chips = '';
  if (ui.mode === 'build') {
    chips = `${playerChips}
      <label class="rule-toggle">
        <input type="checkbox" data-change="distance" ${state.allowDistanceBreak ? 'checked' : ''}/>
        Allow distance-rule breaks <span>(to match a placement already on the real board)</span>
      </label>`;
  } else if (ui.mode === 'roads') {
    chips = playerChips;
  }
  return `
  <nav class="toolbar">
    <div class="modes${modes.length === 1 ? ' single' : ''}" role="tablist">
      ${modes.map(([m, label]) => `<button class="mode ${m === ui.mode ? 'on' : ''}" data-action="mode" data-mode="${m}" role="tab" aria-selected="${m === ui.mode}">${label}</button>`).join('')}
    </div>
    ${chips}
    <p class="hint">${ui.notice ? `<strong>${escapeHtml(ui.notice)}</strong>` : hint}</p>
    <div class="game-options" role="group" aria-label="Game options">
      <span>Show</span>
      <label class="switch"><input type="checkbox" data-change="feature" data-feature="roads" ${roads ? 'checked' : ''}/><i></i> 🛣️ Roads</label>
      <label class="switch"><input type="checkbox" data-change="feature" data-feature="harbors" ${harbors ? 'checked' : ''}/><i></i> ⚓ Harbors</label>
    </div>
  </nav>`;
}

export function renderMapEditor(state: GameState, ui: UIState): string {
  const def = LAYOUTS[state.layout];
  const terrainUsed = Object.fromEntries(TERRAINS.map((t) => [t, state.hexes.filter((h) => h.terrain === t).length]));
  const numberUsed: Record<number, number> = {};
  for (const h of state.hexes) if (h.number) numberUsed[h.number] = (numberUsed[h.number] ?? 0) + 1;
  const setCount = state.hexes.filter((h) => h.terrain !== null && (h.terrain === 'desert' || h.number !== null)).length;

  const progress = `<p class="map-progress"><b>${setCount}</b> / ${state.hexes.length} hexes complete</p>`;
  const randomise = renderHarborPicker(state, ui) + renderRandomise(state, ui);

  if (ui.selectedHex === null) {
    return `<section class="panel editor">${progress}<p class="muted">Tap any hex on the board to set it, then type its letter, Tab, number, Enter. Enter saves and moves on to the next hex, row by row.</p>${randomise}</section>`;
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
    ${randomise}
  </section>`;
}

/** Which harbor the next tap on a sea spot places (Edit map, when harbors are on). */
function renderHarborPicker(state: GameState, ui: UIState): string {
  if (!featureOn(state, 'harbors')) return '';
  const used: Record<string, number> = {};
  for (const k of Object.values(state.harbors ?? {})) used[k] = (used[k] ?? 0) + 1;
  const expected = HARBOR_COUNTS[state.layout];
  return `
  <div class="harbor-picker">
    <span class="randomise-title">⚓ Harbors</span>
    <div class="harbor-chips" role="radiogroup" aria-label="Harbor to place">
      ${HARBOR_KINDS.map((k) => `
        <button class="chip-mini ${k === ui.harborKind ? 'on' : ''}" data-action="select-harbor" data-kind="${k}" role="radio" aria-checked="${k === ui.harborKind}" title="${harborLabel(k)}">
          ${k === 'any' ? '<b>3:1</b>' : `${resIcon(k)} 2:1`}
          <span class="count ${(used[k] ?? 0) > expected[k] ? 'over' : ''}">${used[k] ?? 0}/${expected[k]}</span>
        </button>`).join('')}
    </div>
    <p class="muted small">Pick one, then tap a dot in the sea. Tap a harbor to remove it, or to swap it for the one picked.</p>
  </div>`;
}

/** Before the game starts: board checklist and the Start game button. */
export function renderStartCard(state: GameState): string {
  const done = state.hexes.filter((h) => h.terrain === 'desert' || (h.terrain !== null && h.number !== null)).length;
  const ready = mapComplete(state);
  const harbors = featureOn(state, 'harbors');
  const placed = Object.keys(state.harbors ?? {}).length;
  const expected = Object.values(HARBOR_COUNTS[state.layout]).reduce((a, b) => a + b, 0);
  return `
  <section class="panel start-card">
    <h2>Setting up the ${GAME_NAMES.catan} board</h2>
    <ul class="checklist">
      <li class="${ready ? 'ok' : ''}">${ready ? '✓' : '○'} Hexes <b>${done} / ${state.hexes.length}</b> set</li>
      ${harbors ? `<li class="${placed >= expected ? 'ok' : ''}">${placed >= expected ? '✓' : '○'} Harbors <b>${placed} / ${expected}</b> placed <span class="muted">(optional)</span></li>` : ''}
    </ul>
    <button class="btn primary big" data-action="start-game" ${ready ? '' : 'disabled'}>Start game →</button>
    <p class="muted note">${ready
      ? 'After starting you can still edit or shuffle the map, until the first settlement, city or road goes down.'
      : 'Every hex needs terrain, and every hex except the desert needs a number. Or use 🎲 Randomise.'}</p>
  </section>`;
}

/** Deal a random map from the printed set: terrain, numbers, both, or harbors. */
function renderRandomise(state: GameState, ui: UIState): string {
  return `
  <div class="randomise" role="group" aria-label="Randomise">
    <span class="randomise-title">🎲 Randomise</span>
    <button class="btn ghost small" data-action="shuffle" data-what="terrain">Terrain</button>
    <button class="btn ghost small" data-action="shuffle" data-what="numbers">Numbers</button>
    <button class="btn ghost small" data-action="shuffle" data-what="both">Both</button>
    ${featureOn(state, 'harbors') ? '<button class="btn ghost small" data-action="shuffle" data-what="harbors">Harbors</button>' : ''}
    <label class="red-rule"><input type="checkbox" data-change="separate-red" ${ui.separateRed ? 'checked' : ''}/> Keep <b class="red">6</b> &amp; <b class="red">8</b> apart</label>
  </div>`;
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

export function renderDicePad(lastRoll: number | null, pending: number | null, confirmRolls: boolean): string {
  const nums = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  return `
  <section class="panel dice${pending !== null ? ' has-pending' : ''}">
    <h2>What did they roll?</h2>
    <div class="dice-pad">
      ${nums.map((n) => `<button class="die ${n === 6 || n === 8 ? 'hot' : ''} ${n === 7 ? 'seven' : ''} ${n === lastRoll && pending === null ? 'last' : ''} ${n === pending ? 'pending' : ''}" data-action="roll" data-num="${n}" aria-pressed="${n === pending}">
        <span>${n}</span><i>${n === 7 ? 'robber' : '•'.repeat(pips(n))}</i>
      </button>`).join('')}
    </div>
    ${pending !== null ? `
      <div class="confirm-bar" role="group" aria-label="Confirm roll">
        <button class="btn primary" data-action="confirm-roll">Confirm ${pending} <kbd>Enter</kbd></button>
        <button class="btn ghost-dark" data-action="cancel-roll">Cancel <kbd>Esc</kbd></button>
      </div>` : ''}
    <label class="toggle">
      <input type="checkbox" data-change="confirm-rolls" ${confirmRolls ? 'checked' : ''}/>
      <span>Confirm each roll before paying out</span>
    </label>
    <p class="dice-tip">On a keyboard, just type the number.</p>
  </section>`;
}

function handChips(hand: Hand, sign = '+'): string {
  return RESOURCES.filter((r) => hand[r] > 0)
    .map((r) => `<span class="res-chip r-${r}">${sign}${hand[r]} ${resIcon(r)} <em>${resLabel(r)}</em></span>`).join('');
}

export function renderResult(state: GameState, ui: UIState, me: number | null = null, myBest: number[] = [], canEdit = true): string {
  const r = ui.result;
  if (!r) return '';
  if (r.roll === 7) {
    return `<section class="panel result seven" data-seq="${ui.rollSeq}">
      <div class="result-roll">7</div>
      <div class="result-body">
        <h3>No production.</h3>
        <p>Anyone holding more than 7 cards discards half. ${canEdit ? 'Tap a hex to move the robber.' : 'The robber moves.'}</p>
      </div>
    </section>`;
  }
  const mine = me !== null ? handTotal(r.paid[me] ?? { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 }) : 0;
  const bestHit = me !== null && mine > 0 && myBest.includes(r.roll);
  const rows = state.players.map((p, i) => {
    const got = handTotal(r.paid[i]);
    return `<li class="payout ${got ? '' : 'none'}${i === me ? ' me' : ''}" style="--i:${i}">
      <span class="swatch" style="--c:${p.color}"></span>
      <b>${escapeHtml(p.name)}${i === me ? ' <em class="you">You</em>' : ''}</b>
      <span class="chips">${got ? handChips(r.paid[i]) : '<span class="muted">nothing</span>'}</span>
    </li>`;
  }).join('');
  const blocked = state.players.flatMap((p, i) => handTotal(r.blocked[i]) ? [`${escapeHtml(p.name)} ${handChips(r.blocked[i], '−')}`] : []);
  const anything = r.paid.some((h) => handTotal(h) > 0);
  return `
  <section class="panel result${bestHit ? ' best-hit' : ''}" data-seq="${ui.rollSeq}">
    <div class="result-roll ${r.roll === 6 || r.roll === 8 ? 'hot' : ''}">${r.roll}</div>
    <div class="result-body">
      ${bestHit ? `<p class="best-banner">⭐ Your best number! <b>+${mine} ${mine === 1 ? 'card' : 'cards'}</b></p>` : ''}
      ${anything ? '' : '<h3>Nobody collects.</h3>'}
      <ul class="payouts">${rows}</ul>
      ${blocked.length ? `<p class="blocked">🥷 Robber blocked: ${blocked.join(' · ')}</p>` : ''}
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
    return `<li><b class="${e.roll === 6 || e.roll === 8 ? 'hot' : ''}">${e.roll}</b> ${parts.length ? parts.join(' ') : '<span class="muted">—</span>'}</li>`;
  }).join('');
  return `
  <section class="panel log">
    <h2>Rolls <small>${state.rollLog.length}</small></h2>
    <div class="hist">${hist}</div>
    <ol class="log-list">${items}</ol>
  </section>`;
}
