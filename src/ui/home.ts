import type { GameState } from '../types';
import { escapeHtml } from './theme';

function card(inner: string, wide = false): string {
  return `<main class="setup"><div class="setup-card${wide ? ' wide' : ''}">${inner}</div></main>`;
}

function errorLine(error: string | null | undefined): string {
  return error ? `<p class="form-error" role="alert">${escapeHtml(error)}</p>` : '';
}

export function renderLoading(): string {
  return card(`<p class="eyebrow">In-person game ledger</p><h1>Game Ledger</h1><p class="lede">Connecting…</p>`);
}

const back = '<button type="button" class="back-link" data-action="back">← Back</button>';

export interface HomeOptions {
  /** A sync server is reachable. Without one this is the one-device version (everything saved in the browser). */
  online: boolean;
  /** A game this device has open and can go back to. */
  current?: { title: string; ended: boolean };
}

/** The start screen: carry on, or pick the kind of game. Everything else has its own page. */
export function renderHome(error: string | null, opts: HomeOptions): string {
  const resumeNow = opts.current
    ? `<ul class="choice-list"><li class="choice resume">
        <div class="choice-text"><b>${opts.current.ended ? 'Your last game' : 'Game in progress'}</b><span>${escapeHtml(opts.current.title)}${opts.current.ended ? ' · finished' : ''}</span></div>
        <div class="choice-actions"><button class="btn primary" data-action="resume-game">${opts.current.ended ? 'Open →' : 'Resume →'}</button></div>
      </li></ul>`
    : '';
  return card(`
    <p class="eyebrow">In-person game ledger</p>
    <h1>Game Ledger</h1>
    <p class="lede">Keeps the score and a record of the games you play around the table, like Catan and Scrabble.</p>
    ${errorLine(error)}
    ${resumeNow}
    <div class="start-big">
      <button class="start-tile big-tile" data-action="go-screen" data-screen="groups">
        <span class="start-icon" aria-hidden="true">👥</span><b>Group game</b>
        <small>With the people you play with regularly. Their games and stats are kept.</small>
      </button>
      <button class="start-tile big-tile go" data-action="home-start" data-group="">
        <span class="start-icon" aria-hidden="true">▶</span><b>No-group game</b>
        <small>A one-off game. Nothing is kept once it's over.</small>
      </button>
    </div>
    <div class="start-small">
      <button class="btn ghost-dark" data-action="go-screen" data-screen="previous">🕘 Previous games</button>
      ${opts.online ? '<button class="btn ghost-dark" data-action="go-screen" data-screen="join">🔗 Join someone else’s game</button>' : ''}
    </div>`);
}

export interface HomeGroup {
  id: string;
  name: string;
  /** e.g. "3 players · 5 past games". */
  note?: string;
  open?: boolean;
}

/** Group game: what a group is, pick one of yours, or make one. */
export function renderGroupChooser(groups: HomeGroup[], error: string | null, opts: { online: boolean }): string {
  const groupCard = (g: HomeGroup) => `
        <li class="choice">
          <div class="choice-text"><b>${escapeHtml(g.name)}</b><span>${escapeHtml(g.note ?? 'Past games, players and stats')}${g.open ? ' · no password' : ''}</span></div>
          <div class="choice-actions">
            <button class="btn primary" data-action="home-start" data-group="${escapeHtml(g.id)}">Start a game →</button>
            <a class="btn ghost-dark small" href="?group=${encodeURIComponent(g.id)}">Players &amp; past games</a>
          </div>
        </li>`;
  return card(`
    ${back}
    <p class="eyebrow">Group game</p>
    <h1>Pick your group</h1>
    <p class="group-explainer"><b>What’s a group?</b> The people you play with regularly, like your family or your Friday night friends. Game Ledger remembers a group’s players and every game you finish together, so you can look back at old games and see who wins most.</p>
    ${errorLine(error)}
    <section class="home-section">
      <h2 class="form-h">Your groups</h2>
      ${groups.length ? `<ul class="choice-list">${groups.map(groupCard).join('')}</ul>` : '<p class="muted">You haven’t made a group yet. Create one below.</p>'}
    </section>
    <section class="home-section">
      <h2 class="form-h">Create a group</h2>
      <form id="group-create-form" class="stack">
        <label class="field"><span>Group name</span>
          <input type="text" name="name" placeholder="e.g. Friday night, The Smiths" maxlength="40" autocomplete="off" required/></label>
        ${opts.online ? `
        <label class="check-tile no-pw"><input type="checkbox" name="noPassword"/> No password <span>anyone who knows the group’s code can see and change it</span></label>
        <label class="field gm-pw"><span>Game-master password <small>so only you can manage the group, from any device</small></span>
          <input type="password" name="gmPassword" autocomplete="new-password" minlength="4"/></label>`
    : '<p class="hint-dark">It’s saved in this browser, on this device.</p>'}
        <button type="submit" class="btn primary">Create group</button>
      </form>
    </section>
    ${opts.online ? `<details class="home-details">
      <summary>Open a group you run on another device</summary>
      <form id="group-open-form" class="stack">
        <input type="text" name="code" placeholder="Group code" autocomplete="off" required/>
        <input type="password" name="gmPassword" placeholder="Game-master password (leave empty if it has none)" autocomplete="current-password"/>
        <button type="submit" class="btn">Open group</button>
      </form>
    </details>` : ''}`);
}

export interface PreviousGame {
  /** Where it opens. */
  href: string;
  title: string;
  /** e.g. "In progress", "Game master", or when it finished. */
  detail: string;
  /** The group it belongs to, if any. */
  group?: string;
  winner?: string;
}

/** Previous games: what this device has played (or is playing), plus each group's history. */
export function renderPrevious(games: PreviousGame[], groups: HomeGroup[], opts: { online: boolean; current?: { title: string; ended: boolean; group?: string } }): string {
  const row = (g: PreviousGame) => `
      <li><a href="${escapeHtml(g.href)}" class="game-link">
        <b>${escapeHtml(g.title)}</b>
        <span>${g.group ? `<em class="group-tag">${escapeHtml(g.group)}</em> ` : '<em class="group-tag none">No group</em> '}${escapeHtml(g.detail)}${g.winner ? ` · 👑 ${escapeHtml(g.winner)}` : ''}</span>
      </a></li>`;
  const current = opts.current
    ? `<ul class="choice-list"><li class="choice resume">
        <div class="choice-text"><b>${opts.current.ended ? 'Your last game' : 'Game in progress'}</b><span>${opts.current.group ? `<em class="group-tag">${escapeHtml(opts.current.group)}</em> ` : '<em class="group-tag none">No group</em> '}${escapeHtml(opts.current.title)}</span></div>
        <div class="choice-actions"><button class="btn primary" data-action="resume-game">${opts.current.ended ? 'Open →' : 'Resume →'}</button></div>
      </li></ul>`
    : '';
  return card(`
    ${back}
    <p class="eyebrow">Previous games</p>
    <h1>Your games</h1>
    ${current}
    <section class="home-section">
      <h2 class="form-h">${opts.online ? 'Games on this device' : 'Finished games'}</h2>
      ${games.length ? `<ul class="game-list">${games.map(row).join('')}</ul>` : `<p class="muted">${opts.online ? 'Games you start or join show up here, so you can go back to them.' : 'Finished group games show up here.'}</p>`}
    </section>
    ${groups.length ? `<section class="home-section">
      <h2 class="form-h">Every finished game, by group</h2>
      <ul class="game-list">${groups.map((g) => `<li><a href="?group=${encodeURIComponent(g.id)}" class="game-link"><b>${escapeHtml(g.name)}</b><span>${escapeHtml(g.note ?? 'Past games, players and stats')}</span></a></li>`).join('')}</ul>
    </section>` : ''}`);
}

/** Join someone else's game with their invite link or game code. */
export function renderJoin(error: string | null): string {
  return card(`
    ${back}
    <p class="eyebrow">Join a game</p>
    <h1>Join someone else’s game</h1>
    <p class="lede">Scan the game master’s QR code with your phone camera, or paste their invite link here. You can also type the game code.</p>
    ${errorLine(error)}
    <form id="join-form" class="stack">
      <input type="text" name="code" placeholder="Invite link or game code" autocomplete="off" required autofocus/>
      <input type="text" name="password" placeholder="Password (not needed if it's in the link, or the game has none)" autocomplete="off"/>
      <button type="submit" class="btn primary big">Join →</button>
    </form>`);
}

export function renderJoinPassword(gameId: string, error: string | null): string {
  return card(`
    <p class="eyebrow">Join game <b>${escapeHtml(gameId)}</b></p>
    <h1>What's the password?</h1>
    <p class="lede">Ask the game master. It's also built into the invite link and QR code.</p>
    ${errorLine(error)}
    <form id="password-form" class="stack">
      <input type="text" name="password" autocomplete="off" autofocus required placeholder="Password"/>
      <button type="submit" class="btn primary big">Join →</button>
    </form>
    <p class="fineprint"><a href="./">← Back</a></p>`);
}

export function renderClaim(gameId: string, summary: string, joinPassword: string, error: string | null): string {
  return card(`
    <p class="eyebrow">Game <b>${escapeHtml(gameId)}</b></p>
    <h1>Become the game master</h1>
    <p class="lede">This game (${escapeHtml(summary)}) was started before game masters existed. Set two passwords to take charge of it. Everything on the board stays as it is.</p>
    ${errorLine(error)}
    <form id="claim-form" class="stack">
      ${passwordFields(joinPassword)}
      <button type="submit" class="btn primary big">Become game master →</button>
    </form>`);
}

export function passwordFields(joinPassword: string, showGm = true): string {
  return `
    <label class="field"><span>Join password <small>players type this, or it's in your invite link</small></span>
      <input type="text" name="password" value="${escapeHtml(joinPassword)}" autocomplete="off" required/></label>
    ${showGm ? `<label class="field"><span>Game-master password <small>only you: lets you control the game from any device</small></span>
      <input type="password" name="gmPassword" autocomplete="new-password" required/></label>` : ''}`;
}

/** "Who are you?" — pick a player, just watch, or (with the GM password) take control. */
export function renderWho(state: GameState, opts: { gameId: string; isGM: boolean; me: number | null | undefined; error: string | null; open?: boolean }): string {
  const players = state.players.map((p, i) => `
    <button class="who-btn ${opts.me === i ? 'on' : ''}" data-action="be-player" data-player="${i}">
      <span class="swatch big" style="--c:${p.color}"></span>${escapeHtml(p.name)}
    </button>`).join('');
  return card(`
    <p class="eyebrow">Game <b>${escapeHtml(opts.gameId)}</b></p>
    <h1>Who are you?</h1>
    <p class="lede">Pick your name so your numbers and points are highlighted for you. You can change it any time.</p>
    ${errorLine(opts.error)}
    <div class="who-grid">${players}</div>
    <button class="who-btn watch ${opts.me === null ? 'on' : ''}" data-action="be-player" data-player="none">👀 Just watching</button>
    ${opts.isGM
      ? '<p class="hint-dark">You are the game master on this device.</p>'
      : opts.open
        ? `<details class="gm-takeover">
          <summary>I'm the game master</summary>
          <p class="hint-dark">This game has no password, so any device can take control.</p>
          <button class="btn" data-action="take-gm">Take control</button>
        </details>`
        : `<details class="gm-takeover">
          <summary>I'm the game master</summary>
          <form id="gm-form" class="stack">
            <input type="password" name="gmPassword" placeholder="Game-master password" autocomplete="current-password" required/>
            <button type="submit" class="btn">Take control</button>
          </form>
        </details>`}`, true);
}
