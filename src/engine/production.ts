import { buildBoard } from '../board/geometry';
import { RESOURCES, type GameState, type Hand } from '../types';

export function emptyHand(): Hand {
  return { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
}

export function handTotal(hand: Hand): number {
  return RESOURCES.reduce((sum, r) => sum + hand[r], 0);
}

export interface ProductionResult {
  roll: number;
  /** What each player collects. The bank is treated as unlimited. */
  paid: Hand[];
  /** What the robber's hex would have produced, per player. */
  blocked: Hand[];
}

export function computeProduction(state: GameState, roll: number): ProductionResult {
  const geom = buildBoard(state.layout);
  const paid = state.players.map(() => emptyHand());
  const blocked = state.players.map(() => emptyHand());

  if (roll !== 7) {
    for (const [key, building] of Object.entries(state.buildings)) {
      const vertex = geom.vertexByKey.get(key);
      if (!vertex || !paid[building.player]) continue;
      const amount = building.type === 'city' ? 2 : 1;
      for (const hexId of vertex.hexIds) {
        const hex = state.hexes[hexId];
        if (hex.number !== roll || hex.terrain === null || hex.terrain === 'desert') continue;
        const target = hexId === state.robberHex ? blocked : paid;
        target[building.player][hex.terrain] += amount;
      }
    }
  }

  return { roll, paid, blocked };
}

/** Corners whose building collects on this roll: it touches a hex with that number and no robber. */
export function litVertices(state: GameState, roll: number | null): Set<string> {
  const geom = buildBoard(state.layout);
  const pays = (id: number) => {
    const hex = state.hexes[id];
    return hex.number === roll && hex.terrain !== null && hex.terrain !== 'desert' && id !== state.robberHex;
  };
  if (roll === null || roll === 7) return new Set();
  return new Set(Object.keys(state.buildings).filter((key) => geom.vertexByKey.get(key)?.hexIds.some(pays)));
}
