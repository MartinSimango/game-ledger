/** Stats for a group's permanent players, worked out from the summaries of its finished games. */
import type { GameKind, GameSummary, Member } from '../types';

export interface KindStats {
  games: number;
  wins: number;
  /** Mean final score (points or Scrabble score). */
  averageScore: number;
  bestScore: number;
}

export interface ScrabbleExtras {
  plays: number;
  bingos: number;
  bestPlay: number;
  bestWord: string | null;
}

export interface CatanExtras {
  longestRoads: number;
  largestArmies: number;
  /** Cards collected from rolls, per game. */
  cardsPerGame: number;
  settlements: number;
  cities: number;
}

export interface MemberStats {
  member: Member;
  games: number;
  wins: number;
  winRate: number;
  byGame: Partial<Record<GameKind, KindStats>>;
  scrabble: ScrabbleExtras | null;
  catan: CatanExtras | null;
}

export interface HeadToHead {
  a: string;
  b: string;
  /** Games both played. */
  games: number;
  aWins: number;
  bWins: number;
  ties: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function memberStats(members: Member[], games: GameSummary[]): MemberStats[] {
  return members.map((member) => {
    const mine = games.flatMap((g) => g.players.filter((p) => p.memberId === member.id).map((p) => ({ g, p })));
    const byGame: MemberStats['byGame'] = {};
    for (const kind of ['catan', 'scrabble'] as const) {
      const rows = mine.filter((r) => r.g.game === kind);
      if (!rows.length) continue;
      byGame[kind] = {
        games: rows.length,
        wins: rows.filter((r) => r.p.won).length,
        averageScore: round1(rows.reduce((n, r) => n + r.p.score, 0) / rows.length),
        bestScore: Math.max(...rows.map((r) => r.p.score)),
      };
    }
    const sc = mine.filter((r) => r.g.game === 'scrabble');
    const ca = mine.filter((r) => r.g.game === 'catan');
    const bestWordRow = sc.reduce<(typeof sc)[number] | null>((b, r) => (!b || (r.p.details.bestPlay ?? 0) > (b.p.details.bestPlay ?? 0) ? r : b), null);
    const sum = (rows: typeof mine, key: string) => rows.reduce((n, r) => n + (r.p.details[key] ?? 0), 0);
    return {
      member,
      games: mine.length,
      wins: mine.filter((r) => r.p.won).length,
      winRate: mine.length ? Math.round((mine.filter((r) => r.p.won).length / mine.length) * 100) : 0,
      byGame,
      scrabble: sc.length
        ? {
          plays: sum(sc, 'plays'),
          bingos: sum(sc, 'bingos'),
          bestPlay: bestWordRow?.p.details.bestPlay ?? 0,
          bestWord: bestWordRow?.p.bestWord ?? null,
        }
        : null,
      catan: ca.length
        ? {
          longestRoads: sum(ca, 'longestRoad'),
          largestArmies: sum(ca, 'largestArmy'),
          cardsPerGame: round1(sum(ca, 'cards') / ca.length),
          settlements: sum(ca, 'settlements'),
          cities: sum(ca, 'cities'),
        }
        : null,
    };
  });
}

/** How each pair of permanent players has fared against each other: higher score in the same game wins. */
export function headToHead(members: Member[], games: GameSummary[]): HeadToHead[] {
  const out: HeadToHead[] = [];
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      const a = members[i].id;
      const b = members[j].id;
      const row: HeadToHead = { a, b, games: 0, aWins: 0, bWins: 0, ties: 0 };
      for (const g of games) {
        const pa = g.players.find((p) => p.memberId === a);
        const pb = g.players.find((p) => p.memberId === b);
        if (!pa || !pb) continue;
        row.games++;
        if (pa.score > pb.score) row.aWins++;
        else if (pb.score > pa.score) row.bWins++;
        else row.ties++;
      }
      if (row.games) out.push(row);
    }
  }
  return out;
}
