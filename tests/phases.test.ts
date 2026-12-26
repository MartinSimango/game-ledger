import { describe, expect, it } from 'vitest';
import { buildBoard, isCoastal } from '../src/board/geometry';
import {
  canEditMap, commit, endGame, gameEnded, gameStarted, mapLocked, placeBuilding, placeRoad, type Session, setHarbor, setHexTerrain,
  startGame, undo,
} from '../src/engine/actions';
import { withLedger } from '../src/engine/ledger';
import { shuffleMap } from '../src/engine/random';
import type { GameState } from '../src/types';
import { game, vertexOf } from './helpers';

const full = () => shuffleMap(game(), { separateRed: false }).state;
const coast = buildBoard('base').edges.find(isCoastal)!.key;
const edge = buildBoard('base').edges[0].key;

describe('game phases', () => {
  it('a new game is being set up: not started, map editable', () => {
    const s = game();
    expect(gameStarted(s)).toBe(false);
    expect(canEditMap(s)).toBe(true);
  });

  it('Start game needs a complete map', () => {
    const s = game();
    expect(startGame(s)).toBe(s);
    const started = startGame(full());
    expect(gameStarted(started)).toBe(true);
    expect(mapLocked(started)).toBe(false);
  });

  it('after the start the map stays editable until the first build', () => {
    let s = startGame(full());
    const changed = setHexTerrain(s, 0, s.hexes[0].terrain === 'ore' ? 'wood' : 'ore');
    expect(changed).not.toBe(s);
    s = placeBuilding(s, vertexOf('base', [0, 3, 4]), 0);
    expect(mapLocked(s)).toBe(true);
    expect(setHexTerrain(s, 0, s.hexes[0].terrain === 'ore' ? 'wood' : 'ore')).toBe(s);
    expect(setHarbor(s, coast, 'any')).toBe(s);
  });

  it('a road also locks the map, and undoing the first build unlocks it', () => {
    let session: Session = { state: startGame(full()), history: [], future: [] };
    session = commit(session, placeRoad(session.state, edge, 1));
    expect(mapLocked(session.state)).toBe(true);
    session = undo(session);
    expect(mapLocked(session.state)).toBe(false);
  });

  it('building before the start does not lock anything', () => {
    const s = placeBuilding(full(), vertexOf('base', [0, 3, 4]), 0);
    expect(mapLocked(s)).toBe(false);
  });

  it('older saves without the flags: started and locked once something was built', () => {
    const legacy = (s: GameState): GameState => {
      const copy = structuredClone(s);
      delete copy.started;
      delete copy.mapLocked;
      return copy;
    };
    expect(gameStarted(legacy(full()))).toBe(false);
    const built = legacy(placeBuilding(full(), vertexOf('base', [0, 3, 4]), 0));
    expect(gameStarted(built)).toBe(true);
    expect(mapLocked(built)).toBe(true);
  });
});

describe('ending the game', () => {
  it('needs a started game, records the winner, and can only happen once', () => {
    const notStarted = full();
    expect(endGame(notStarted, 0)).toBe(notStarted);
    const s = startGame(full());
    const ended = endGame(s, 2);
    expect(gameEnded(ended)).toBe(true);
    expect(ended.ended?.winner).toBe(2);
    expect(endGame(ended, 1)).toBe(ended);
    expect(endGame(s, 9)).toBe(s); // no such player
    expect(endGame(s, null).ended?.winner).toBeNull();
  });

  it('is written in the ledger with the winner, and undo reopens the game', () => {
    let session: Session = { state: startGame(full()), history: [], future: [] };
    session = commit(session, withLedger(session.state, endGame(session.state, 1)));
    const last = session.state.ledger!.at(-1)!;
    expect(last).toMatchObject({ kind: 'end', player: 1 });
    expect(last.text).toMatch(/^won the game with \d+ points? on the board$/);
    session = undo(session);
    expect(gameEnded(session.state)).toBe(false);
  });
});
