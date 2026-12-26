import { buildBoard } from '../board/geometry';
import { RESOURCES, type GameState, type HarborKind, type LayoutId } from '../types';

export const HARBOR_KINDS: readonly HarborKind[] = ['any', ...RESOURCES];

/** How many of each harbor the printed boards have (a hint, like the terrain counts). */
export const HARBOR_COUNTS: Record<LayoutId, Record<HarborKind, number>> = {
  base: { any: 4, wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 1 },
  ext56: { any: 5, wood: 1, brick: 1, sheep: 2, wheat: 1, ore: 1 },
};

/** The harbors each player can use: a settlement or city on either corner of the harbor's edge. */
export function harborAccess(state: GameState): HarborKind[][] {
  const geom = buildBoard(state.layout);
  const access: HarborKind[][] = state.players.map(() => []);
  for (const [key, kind] of Object.entries(state.harbors ?? {})) {
    const edge = geom.edgeByKey.get(key);
    if (!edge) continue;
    for (const v of [edge.a, edge.b]) {
      const b = state.buildings[v];
      if (b && access[b.player] && !access[b.player].includes(kind)) access[b.player].push(kind);
    }
  }
  // 3:1 first, then resources in their usual order.
  return access.map((kinds) => HARBOR_KINDS.filter((k) => kinds.includes(k)));
}
