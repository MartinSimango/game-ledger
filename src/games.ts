import type { GameKind, GameState } from './types';

/** What each game is called on screen. The app itself is "Game Ledger". */
export const GAME_NAMES: Record<GameKind, string> = { catan: 'Catan', scrabble: 'Scrabble' };

export const gameKind = (state: GameState | null | undefined): GameKind => state?.game ?? 'catan';
export const gameName = (state: GameState | null | undefined): string => GAME_NAMES[gameKind(state)];
