import { buildBoard } from '../board/geometry';
import type { GameState, Hand } from '../types';
import { applyShortageRule, emptyHand, type Shortage } from './bank';

export interface ProductionResult {
  roll: number;
  /** What each player would get before the bank shortage rule. */
  owed: Hand[];
  /** What each player actually receives. */
  paid: Hand[];
  /** What the robber's hex would have produced, per player. */
  blocked: Hand[];
  shortages: Shortage[];
}

export function computeProduction(state: GameState, roll: number): ProductionResult {
  const geom = buildBoard(state.layout);
  const owed = state.players.map(() => emptyHand());
  const blocked = state.players.map(() => emptyHand());

  if (roll !== 7) {
    for (const [key, building] of Object.entries(state.buildings)) {
      const vertex = geom.vertexByKey.get(key);
      if (!vertex || !owed[building.player]) continue;
      const amount = building.type === 'city' ? 2 : 1;
      for (const hexId of vertex.hexIds) {
        const hex = state.hexes[hexId];
        if (hex.number !== roll || hex.terrain === null || hex.terrain === 'desert') continue;
        const target = hexId === state.robberHex ? blocked : owed;
        target[building.player][hex.terrain] += amount;
      }
    }
  }

  const { paid, shortages } = applyShortageRule(owed, state.bank);
  return { roll, owed, paid, blocked, shortages };
}
