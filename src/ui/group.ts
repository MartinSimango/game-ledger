/** The group page: past games, permanent players and their stats. Game master only. */
import { headToHead, memberStats, type MemberStats } from '../groups/stats';
import { GAME_NAMES } from '../games';
import type { GameKind, GameSummary, Member } from '../types';
import { escapeHtml } from './theme';

export interface GroupGameView {
  /** The game's id on the server, or its own id for games kept on this device. */
  id: string;
  /** null while it's still being played. */
  endedAt: number | null;
  summary: GameSummary | null;
}

export interface GroupData {
  id: string;
  name: string;
  /** Kept in this browser (the one-device version) rather than on a server. */
  local: boolean;
  members: Member[];
  games: GroupGameView[];
}

export type GroupTab = 'games' | 'players' | 'stats';

export interface GroupUI {
  tab: GroupTab;
  /** Member shown in the stats detail. */
  selected: string | null;
  error: string | null;
  notice: string | null;
  loading: boolean;
}

export const newGroupUI = (): GroupUI => ({ tab: 'games', selected: null, error: null, notice: null, loading: true });

const ICON: Record<GameKind, string> = { catan: '⬢', scrabble: '🔤' };

const when = (ms: number) => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

function header(g: GroupData | null): string {
  return `
  <header class="topbar">
    <h1><a href="./?home" class="home-link" title="Your groups">Game Ledger</a></h1>
    ${g ? `<span class="game-chip" title="Your group">${escapeHtml(g.name)}</span>` : ''}
    <div class="topbar-actions">
      ${g ? '<button class="btn ghost" data-action="group-new-game">New game</button>' : ''}
      <button class="btn ghost" data-action="back">← Back</button>
    </div>
  </header>`;
}

export function renderGroup(g: GroupData | null, ui: GroupUI): string {
  if (!g) {
    return `${header(null)}<main class="group-page"><section class="panel"><p class="${ui.error ? 'form-error' : 'muted'}">${ui.error ? escapeHtml(ui.error) : 'Loading…'}</p></section></main>`;
  }
  const tabs: [GroupTab, string][] = [['games', 'Past games'], ['players', 'Players'], ['stats', 'Stats']];
  const body = ui.tab === 'games' ? renderGames(g) : ui.tab === 'players' ? renderPlayers(g, ui) : renderStats(g, ui);
  return `${header(g)}
  <main class="group-page">
    <nav class="group-tabs views" role="tablist" aria-label="Group">
      ${tabs.map(([id, label]) => `<button class="${ui.tab === id ? 'on' : ''}" data-action="group-tab" data-tab="${id}" role="tab" aria-selected="${ui.tab === id}">${label}</button>`).join('')}
    </nav>
    ${ui.error ? `<p class="form-error" role="alert">${escapeHtml(ui.error)}</p>` : ''}
    ${ui.notice ? `<p class="hint-note">${escapeHtml(ui.notice)}</p>` : ''}
    ${g.local ? '' : `<p class="muted small group-code">Group code <b>${escapeHtml(g.id)}</b>. To open this group on another phone or computer, use <i>Group game → Open a group you run on another device</i> with this code and the group’s game-master password.</p>`}
    ${body}
  </main>`;
}

// ── Past games ──────────────────────────────────────────────────────────────

function renderGames(g: GroupData): string {
  if (!g.games.length) {
    return `<section class="panel"><h2>Past games</h2><p class="muted">Nothing here yet. Finished games show up here, ready to look back at, replay and rewind.</p></section>`;
  }
  const card = (game: GroupGameView) => {
    const s = game.summary;
    const done = game.endedAt !== null && !!s;
    const rows = s
      ? [...s.players.keys()].sort((a, b) => s.players[b].score - s.players[a].score || a - b).map((i) => {
        const p = s.players[i];
        return `<li class="${p.won ? 'won' : ''}"><span class="swatch" style="--c:${p.color}"></span><b>${escapeHtml(p.name)}</b>${p.won ? ' <span class="crown" title="Winner">👑</span>' : ''}<span class="hc-score">${p.score}</span></li>`;
      }).join('')
      : '';
    return `
    <li><button class="history-card${done ? '' : ' live'}" data-action="group-open-game" data-id="${escapeHtml(game.id)}">
      <span class="hc-head">
        <span class="hc-game">${s ? `${ICON[s.game]} ${GAME_NAMES[s.game]}` : 'Game in progress'}</span>
        <span class="hc-when">${done ? when(game.endedAt!) : '<em>In progress</em>'}</span>
      </span>
      ${rows ? `<ul class="hc-players">${rows}</ul>` : '<span class="muted">Open it to carry on.</span>'}
      <span class="hc-open">${done ? 'Look back, replay →' : 'Open →'}</span>
    </button></li>`;
  };
  return `
  <section class="panel">
    <h2>Past games <small>${g.games.filter((x) => x.endedAt !== null).length} finished</small></h2>
    <p class="muted small">Finished games can be looked at and replayed, but never changed.${g.local ? ' On this device the ledger is kept, but not the move-by-move replay (that needs the sync server).' : ''}</p>
    <ol class="history-list">${g.games.map(card).join('')}</ol>
  </section>`;
}

// ── Permanent players ───────────────────────────────────────────────────────

function renderPlayers(g: GroupData, ui: GroupUI): string {
  void ui;
  const active = g.members.filter((m) => !m.archived);
  const archived = g.members.filter((m) => m.archived);
  const row = (m: Member) => `
    <li>
      <form id="member-edit" class="member-row">
        <input type="hidden" name="memberId" value="${escapeHtml(m.id)}"/>
        <input type="color" name="color" value="${escapeHtml(m.color)}" aria-label="${escapeHtml(m.name)}’s colour"/>
        <input type="text" name="name" value="${escapeHtml(m.name)}" maxlength="16" aria-label="Name"/>
        <button type="submit" class="btn small">Save</button>
        <button type="button" class="btn small ghost" data-action="member-archive" data-id="${escapeHtml(m.id)}" data-archived="${m.archived ? '0' : '1'}">${m.archived ? 'Bring back' : 'Retire'}</button>
      </form>
    </li>`;
  return `
  <section class="panel">
    <h2>Permanent players <small>${active.length}</small></h2>
    <p class="muted small">Pick them when you start a game and their results are tracked across every game. Retiring someone hides them from the picker but keeps their history.</p>
    ${active.length ? `<ul class="member-list">${active.map(row).join('')}</ul>` : '<p class="muted">No players yet. Add the people you play with.</p>'}
    <form id="member-add" class="member-row member-add">
      <input type="color" name="color" value="${suggestColor(g.members.length)}" aria-label="Colour"/>
      <input type="text" name="name" placeholder="Name" maxlength="16" autocomplete="off" required aria-label="New player’s name"/>
      <button type="submit" class="btn primary small">Add player</button>
    </form>
    ${archived.length ? `<details class="retired"><summary>Retired players (${archived.length})</summary><ul class="member-list">${archived.map(row).join('')}</ul></details>` : ''}
  </section>`;
}

const SWATCHES = ['#d33f2e', '#2f6fd0', '#e8912b', '#3f9a56', '#8a4fb8', '#17a2a8', '#c2547d', '#7a6a4f'];
const suggestColor = (n: number) => SWATCHES[n % SWATCHES.length];

// ── Stats ───────────────────────────────────────────────────────────────────

function pct(n: number, d: number) {
  return d ? `${Math.round((n / d) * 100)}%` : '—';
}

function renderStats(g: GroupData, ui: GroupUI): string {
  const summaries = g.games.flatMap((x) => (x.summary ? [x.summary] : []));
  const members = g.members.filter((m) => !m.archived || summaries.some((s) => s.players.some((p) => p.memberId === m.id)));
  if (!members.length) {
    return `<section class="panel"><h2>Stats</h2><p class="muted">Add permanent players, and pick them when you start a game, to see their stats here.</p></section>`;
  }
  const stats = memberStats(members, summaries).sort((a, b) => b.wins - a.wins || b.games - a.games || a.member.name.localeCompare(b.member.name));
  const selected = stats.find((s) => s.member.id === ui.selected) ?? stats[0];
  const cell = (s: MemberStats, k: GameKind) => {
    const b = s.byGame[k];
    return b ? `${b.wins}/${b.games} <small class="muted">avg ${b.averageScore}</small>` : '<span class="muted">—</span>';
  };
  const board = `
  <section class="panel">
    <h2>Leaderboard <small>${summaries.length} finished ${summaries.length === 1 ? 'game' : 'games'}</small></h2>
    <div class="table-scroll"><table class="stat-table">
      <thead><tr><th>Player</th><th>Games</th><th>Wins</th><th>Win rate</th><th>Catan <small>wins/games</small></th><th>Scrabble <small>wins/games</small></th></tr></thead>
      <tbody>${stats.map((s) => `<tr class="${selected.member.id === s.member.id ? 'sel' : ''}">
        <td><button class="link-btn" data-action="stats-select" data-id="${escapeHtml(s.member.id)}"><span class="swatch" style="--c:${s.member.color}"></span> ${escapeHtml(s.member.name)}${s.member.archived ? ' <small class="muted">(retired)</small>' : ''}</button></td>
        <td>${s.games}</td><td><b>${s.wins}</b></td><td>${s.games ? `${s.winRate}%` : '—'}</td><td>${cell(s, 'catan')}</td><td>${cell(s, 'scrabble')}</td></tr>`).join('')}</tbody>
    </table></div>
  </section>`;
  return board + renderDetail(selected) + renderHeadToHead(members, summaries);
}

function renderDetail(s: MemberStats): string {
  const tile = (label: string, value: string, sub = '') => `<div class="stat-tile"><span>${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const sc = s.scrabble;
  const ca = s.catan;
  const scB = s.byGame.scrabble;
  const caB = s.byGame.catan;
  return `
  <section class="panel">
    <h2><span class="swatch" style="--c:${s.member.color}"></span> ${escapeHtml(s.member.name)}</h2>
    ${s.games ? '' : '<p class="muted">No finished games yet.</p>'}
    ${scB && sc ? `<h3 class="stat-h">Scrabble</h3>
      <div class="stat-tiles">
        ${tile('Games', String(scB.games), `${scB.wins} won (${pct(scB.wins, scB.games)})`)}
        ${tile('Average score', String(scB.averageScore))}
        ${tile('Best game', String(scB.bestScore))}
        ${tile('Best play', String(sc.bestPlay), sc.bestWord ? escapeHtml(sc.bestWord) : '')}
        ${tile('Bingos', String(sc.bingos), `${sc.plays} ${sc.plays === 1 ? 'word' : 'words'} played`)}
      </div>` : ''}
    ${caB && ca ? `<h3 class="stat-h">Catan</h3>
      <div class="stat-tiles">
        ${tile('Games', String(caB.games), `${caB.wins} won (${pct(caB.wins, caB.games)})`)}
        ${tile('Average points', String(caB.averageScore), `best ${caB.bestScore}`)}
        ${tile('Longest road', String(ca.longestRoads), 'times held at the end')}
        ${tile('Largest army', String(ca.largestArmies), 'times held at the end')}
        ${tile('Cards from rolls', String(ca.cardsPerGame), 'per game')}
      </div>` : ''}
  </section>`;
}

function renderHeadToHead(members: Member[], summaries: GameSummary[]): string {
  const rows = headToHead(members, summaries);
  const by = new Map(members.map((m) => [m.id, m]));
  if (!rows.length) {
    return `<section class="panel"><h2>Head to head</h2><p class="muted">Shows up once two permanent players have played in the same game.</p></section>`;
  }
  return `
  <section class="panel">
    <h2>Head to head</h2>
    <p class="muted small">The higher score in a shared game wins.</p>
    <ul class="h2h">${rows.map((r) => {
      const a = by.get(r.a)!;
      const b = by.get(r.b)!;
      return `<li>
        <span class="h2h-name"><span class="swatch" style="--c:${a.color}"></span>${escapeHtml(a.name)}</span>
        <b class="h2h-score ${r.aWins > r.bWins ? 'lead' : ''}">${r.aWins}</b><span class="h2h-dash">–</span><b class="h2h-score ${r.bWins > r.aWins ? 'lead' : ''}">${r.bWins}</b>
        <span class="h2h-name"><span class="swatch" style="--c:${b.color}"></span>${escapeHtml(b.name)}</span>
        <small class="muted">${r.games} ${r.games === 1 ? 'game' : 'games'}${r.ties ? `, ${r.ties} tied` : ''}</small>
      </li>`;
    }).join('')}</ul>
  </section>`;
}

/** Asked for the group's game-master password (this device doesn't know it yet). */
export function renderGroupPassword(groupId: string, error: string | null): string {
  return `
  <main class="setup"><div class="setup-card">
    <p class="eyebrow">Group <b>${escapeHtml(groupId)}</b></p>
    <h1>Game-master password</h1>
    <p class="lede">Only the game master can see a group's history and players.</p>
    ${error ? `<p class="form-error" role="alert">${escapeHtml(error)}</p>` : ''}
    <form id="group-password-form" class="stack">
      <input type="password" name="gmPassword" autocomplete="current-password" autofocus required placeholder="Game-master password"/>
      <button type="submit" class="btn primary big">Open the group →</button>
    </form>
    <p class="fineprint"><a href="./">← Back</a></p>
  </div></main>`;
}
