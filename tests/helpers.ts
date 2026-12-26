import { buildBoard } from '../src/board/geometry';
import { newGame } from '../src/engine/actions';
import type { GameState, LayoutId } from '../src/types';

export function game(layout: LayoutId = 'base', players = 3): GameState {
  const colors = ['#d33', '#36c', '#e90', '#eee', '#3a4', '#741'];
  return newGame(
    layout,
    Array.from({ length: players }, (_, i) => ({ name: `P${i}`, color: colors[i] })),
  );
}

/** Key of the vertex touched by exactly these hexes. */
export function vertexOf(layout: LayoutId, hexIds: number[]): string {
  const want = [...hexIds].sort((a, b) => a - b).join(',');
  const v = buildBoard(layout).vertices.find((v) => [...v.hexIds].sort((a, b) => a - b).join(',') === want);
  if (!v) throw new Error(`no vertex shared by exactly ${want}`);
  return v.key;
}
