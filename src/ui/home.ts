import type { GameCreds } from '../identity';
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

export function renderHome(known: { id: string; creds: GameCreds }[], error: string | null): string {
  const resume = known.length
    ? `<section class="home-section">
        <h2 class="form-h">Your games</h2>
        <ul class="game-list">
          ${known.slice(0, 6).map(({ id, creds }) => `
            <li><a href="?game=${encodeURIComponent(id)}" class="game-link">
              <b>${escapeHtml(id)}</b>
              <span>${creds.gmPassword ? 'Game master' : 'Player'}${creds.title ? ` · ${escapeHtml(creds.title)}` : ''}</span>
            </a></li>`).join('')}
        </ul>
      </section>`
    : '';
  return card(`
    <p class="eyebrow">In-person game ledger</p>
    <h1>Game Ledger</h1>
    <p class="lede">Play on your real board with your own dice, cards and tiles. Game Ledger writes the game down and keeps the score, so nothing at the table gets missed or miscounted. Pick Catan or Scrabble when you start.</p>
    ${errorLine(error)}
    <section class="home-section">
      <button class="btn primary big" data-action="go-create">Start a new game →</button>
      <p class="hint-dark">You'll be the game master: you set up the board and enter the rolls. Everyone else follows along on their phones.</p>
    </section>
    <section class="home-section">
      <h2 class="form-h">Join a game</h2>
      <form id="join-form" class="stack">
        <input type="text" name="code" placeholder="Paste the invite link or type the game code" autocomplete="off" required/>
        <input type="text" name="password" placeholder="Password (not needed if it's in the link)" autocomplete="off"/>
        <button type="submit" class="btn">Join</button>
      </form>
    </section>
    ${resume}`);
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

export function passwordFields(joinPassword: string): string {
  return `
    <label class="field"><span>Join password <small>players type this, or it's in your invite link</small></span>
      <input type="text" name="password" value="${escapeHtml(joinPassword)}" autocomplete="off" required/></label>
    <label class="field"><span>Game-master password <small>only you: lets you control the game from any device</small></span>
      <input type="password" name="gmPassword" autocomplete="new-password" required/></label>`;
}

/** "Who are you?" — pick a player, just watch, or (with the GM password) take control. */
export function renderWho(state: GameState, opts: { gameId: string; isGM: boolean; me: number | null | undefined; error: string | null }): string {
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
      : `<details class="gm-takeover">
          <summary>I'm the game master</summary>
          <form id="gm-form" class="stack">
            <input type="password" name="gmPassword" placeholder="Game-master password" autocomplete="current-password" required/>
            <button type="submit" class="btn">Take control</button>
          </form>
        </details>`}`, true);
}
