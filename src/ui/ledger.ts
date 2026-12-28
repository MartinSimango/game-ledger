import { RESOURCES, type GameState, type Hand, type LedgerEntry, type LedgerKind, type Player } from '../types';
import { escapeHtml, resIcon, resLabel } from './theme';

const ICON: Record<LedgerKind, string> = {
  created: '🆕', start: '🏁', map: '🗺️', harbor: '⚓', settlement: '🏠', city: '🏰', road: '🛣️',
  removed: '✖️', robber: '🦹', roll: '🎲', award: '🏆', option: '⚙️', rewind: '⏪', end: '👑',
  play: '🔤', pass: '⏭️', exchange: '🔄', challenge: '⚖️', adjust: '➕', swap: '🔁',
};

/** Which entries to show: everything, only rolls, or what concerns one player. */
export type LedgerFilter = 'all' | 'rolls' | 'plays' | number;

const hasCards = (h?: Hand) => !!h && RESOURCES.some((r) => h[r] > 0);

function cards(hand: Hand): string {
  return RESOURCES.filter((r) => hand[r] > 0).map((r) => `+${hand[r]} ${resIcon(r)} ${resLabel(r)}`).join(', ');
}

/** One line of plain text for an entry (used in captions and the rewind note). */
export function entryText(e: LedgerEntry, players: Player[]): string {
  if (e.kind === 'roll') {
    if (e.roll === 7) return '7 rolled: robber, nobody collects';
    const who = players.flatMap((p, i) => (hasCards(e.paid?.[i]) ? [`${p.name} ${cards(e.paid![i])}`] : []));
    return `${e.roll} rolled${who.length ? `: ${who.join(' · ')}` : ': nobody collects'}`;
  }
  const name = e.player !== undefined ? players[e.player]?.name ?? 'A player' : '';
  return name ? `${name} ${e.text ?? ''}` : e.text ?? '';
}

function entryHtml(e: LedgerEntry, players: Player[], turn: number | null): string {
  const p = e.player !== undefined ? players[e.player] : undefined;
  const who = p ? `<span class="swatch" style="--c:${p.color}"></span><b>${escapeHtml(p.name)}</b> ` : '';
  let body: string;
  if (e.kind === 'roll') {
    const lines = players.flatMap((pl, i) => hasCards(e.paid?.[i])
      ? [`<li><span class="swatch" style="--c:${pl.color}"></span><b>${escapeHtml(pl.name)}</b> received ${cards(e.paid![i])}</li>`] : []);
    const blocked = players.flatMap((pl, i) => hasCards(e.blocked?.[i]) ? [`${escapeHtml(pl.name)} ${cards(e.blocked![i]).replaceAll('+', '')}`] : []);
    body = `<b class="roll-num${e.roll === 6 || e.roll === 8 ? ' hot' : ''}">${e.roll}</b> rolled${turn !== null ? ` <small class="muted">· turn ${turn}</small>` : ''}
      ${e.roll === 7 ? '<p class="muted">Robber! Nobody collects.</p>'
        : lines.length ? `<ul class="ledger-pay">${lines.join('')}</ul>` : '<p class="muted">Nobody collects.</p>'}
      ${blocked.length ? `<p class="muted small">🦹 Robber blocked ${blocked.join(' · ')}</p>` : ''}`;
  } else {
    body = `${who}${escapeHtml(e.text ?? '')}`;
  }
  return body;
}

function clock(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function matchesFilter(e: LedgerEntry, filter: LedgerFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'rolls') return e.kind === 'roll';
  if (filter === 'plays') return e.kind === 'play' || e.kind === 'challenge';
  return e.player === filter || (e.kind === 'roll' && (hasCards(e.paid?.[filter]) || hasCards(e.blocked?.[filter])));
}

export interface LedgerListOptions {
  filter: LedgerFilter;
  /** Ledger position being replayed (highlighted), or null when showing the live game. */
  current: number | null;
  canReplay: boolean;
}

/** The ledger, newest first. Tapping an entry replays the board at that point. */
export function renderLedgerList(state: GameState, opts: LedgerListOptions): string {
  const ledger = state.ledger ?? [];
  // Games older than the ledger already had rolls: number turns from the game's own roll count.
  const ledgerRolls = ledger.filter((e) => e.kind === 'roll').length;
  let turn = Math.max(0, state.rollLog.length - ledgerRolls);
  const turns = ledger.map((e) => (e.kind === 'roll' ? ++turn : null));
  const rows = ledger.map((e, i) => ({ e, i })).filter(({ e }) => matchesFilter(e, opts.filter)).reverse();
  const chip = (f: LedgerFilter, label: string, swatch?: string) =>
    `<button class="chip-mini ${opts.filter === f ? 'on' : ''}" data-action="ledger-filter" data-filter="${f}" aria-pressed="${opts.filter === f}">${swatch ? `<span class="swatch" style="--c:${swatch}"></span>` : ''}${escapeHtml(label)}</button>`;
  return `
  <section class="panel ledger">
    <h2>Ledger <small>${ledger.length} ${ledger.length === 1 ? 'entry' : 'entries'}</small></h2>
    <div class="ledger-filters" role="group" aria-label="Show">
      ${chip('all', 'Everything')}${state.game === 'scrabble' ? chip('plays', 'Plays') : chip('rolls', 'Rolls')}${state.players.map((p, i) => chip(i, p.name, p.color)).join('')}
    </div>
    ${rows.length ? `<ol class="ledger-list">${rows.map(({ e, i }) => `
      <li class="ledger-entry k-${e.kind}${opts.current === i ? ' current' : ''}${opts.current !== null && i > opts.current ? ' later' : ''}">
        ${opts.canReplay ? `<button class="ledger-jump" data-action="ledger-jump" data-index="${i}" title="Show the board at this point">` : '<div class="ledger-jump">'}
          <span class="ledger-icon" aria-hidden="true">${ICON[e.kind]}</span>
          <span class="ledger-body">${entryHtml(e, state.players, turns[i])}</span>
          <time class="ledger-time" datetime="${new Date(e.at).toISOString()}">${clock(e.at)}</time>
        ${opts.canReplay ? '</button>' : '</div>'}
      </li>`).join('')}</ol>`
      : `<p class="muted">${ledger.length ? 'Nothing matches this filter yet.' : state.game === 'scrabble' ? 'Nothing has happened yet. Every word, pass and challenge will be written here.' : 'Nothing has happened yet. Every build, roll and payout will be written here.'}</p>`}
  </section>`;
}

export interface ReplayBarOptions {
  index: number | null;
  total: number;
  playing: boolean;
  loading: boolean;
  error: string | null;
  caption: string;
  canRewind: boolean;
}

/** Controls for stepping through the game. */
export function renderReplayBar(o: ReplayBarOptions): string {
  const at = o.index ?? o.total - 1;
  return `
  <section class="panel replay-bar${o.index !== null ? ' replaying' : ''}">
    <div class="replay-head">
      <span class="replay-badge">${o.index === null ? '● Live' : `⏪ Replay · ${at + 1} / ${o.total}`}</span>
      ${o.index !== null ? '<button class="btn small ghost" data-action="replay-live">Back to live</button>' : ''}
    </div>
    <div class="replay-controls">
      <button class="btn small ghost" data-action="replay-step" data-to="first" aria-label="First entry" ${o.total ? '' : 'disabled'}>⏮</button>
      <button class="btn small ghost" data-action="replay-step" data-to="prev" aria-label="Previous entry" ${o.total ? '' : 'disabled'}>◀</button>
      <button class="btn small primary" data-action="replay-play" ${o.total ? '' : 'disabled'}>${o.playing ? '⏸ Pause' : '▶ Play'}</button>
      <button class="btn small ghost" data-action="replay-step" data-to="next" aria-label="Next entry" ${o.total ? '' : 'disabled'}>▶</button>
      <button class="btn small ghost" data-action="replay-step" data-to="last" aria-label="Latest entry" ${o.total ? '' : 'disabled'}>⏭</button>
    </div>
    <input class="replay-slider" type="range" min="0" max="${Math.max(0, o.total - 1)}" value="${Math.max(0, at)}" data-change="replay-seek" aria-label="Position in the game" ${o.total ? '' : 'disabled'}/>
    <p class="replay-caption">${o.loading ? 'Loading…' : o.error ? `<span class="roll-error">${escapeHtml(o.error)}</span>` : escapeHtml(o.caption)}</p>
    ${o.canRewind && o.index !== null ? '<button class="btn small danger" data-action="replay-rewind">⏪ Rewind the game to here</button>' : ''}
  </section>`;
}
