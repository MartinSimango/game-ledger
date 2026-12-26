import { describe, expect, it } from 'vitest';
import { buildBoard, isCoastal } from '../src/board/geometry';
import {
  applyRoll, commit, placeBuilding, placeRoad, redo, removeBuilding, type Session, setAward, setHarbor, startGame, undo,
} from '../src/engine/actions';
import { describeChange, withLedger } from '../src/engine/ledger';
import { shuffleMap } from '../src/engine/random';
import { frameVersions } from '../src/replay';
import type { GameState } from '../src/types';
import { game, vertexOf } from './helpers';

const full = () => startGame(shuffleMap(game(), { separateRed: false }).state);
const corner = vertexOf('base', [0, 3, 4]);

/** Apply a change the way the app does: ledger entries added, then committed. */
function act(session: Session, change: (s: GameState) => GameState): Session {
  return commit(session, withLedger(session.state, change(session.state)));
}

describe('ledger entries', () => {
  it('describes builds with the player and where', () => {
    const s = full();
    const [e] = describeChange(s, placeBuilding(s, corner, 1));
    expect(e).toMatchObject({ kind: 'settlement', player: 1 });
    expect(e.text).toMatch(/^built a settlement on /);
    const city = placeBuilding(placeBuilding(s, corner, 1), corner, 1);
    expect(describeChange(placeBuilding(s, corner, 1), city)[0]).toMatchObject({ kind: 'city', player: 1 });
    expect(describeChange(city, removeBuilding(city, corner))[0]).toMatchObject({ kind: 'removed', player: 1 });
  });

  it('describes roads and harbors', () => {
    const s = full();
    const edge = buildBoard('base').edges[3].key;
    expect(describeChange(s, placeRoad(s, edge, 2))[0]).toMatchObject({ kind: 'road', player: 2 });
    const coast = buildBoard('base').edges.find(isCoastal)!.key;
    const before = game();
    expect(describeChange(before, setHarbor(before, coast, 'wheat'))[0]).toMatchObject({ kind: 'harbor', text: '2:1 wheat harbor added' });
  });

  it('a settlement on a harbor says so', () => {
    let s = full();
    const coast = buildBoard('base').edges.find(isCoastal)!;
    s = { ...s, harbors: { [coast.key]: 'any' }, features: { harbors: true } };
    expect(describeChange(s, placeBuilding(s, coast.a, 0))[0].text).toMatch(/\(3:1 harbor\)$/);
  });

  it('records what each player received on a roll', () => {
    let s = placeBuilding(full(), corner, 0);
    const number = [0, 3, 4].map((h) => s.hexes[h].number).find((n) => n !== null)!;
    const next = applyRoll(s, number).state;
    const [e] = describeChange(s, next);
    expect(e).toMatchObject({ kind: 'roll', roll: number });
    expect(Object.values(e.paid![0]).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  it('awards, shuffles and the start get one entry each', () => {
    const s = full();
    expect(describeChange(s, setAward(s, 'longestRoad', 2))[0]).toMatchObject({ kind: 'award', player: 2, text: 'took Longest road' });
    const g = game();
    expect(describeChange(g, shuffleMap(g, { separateRed: false }).state)).toEqual([{ kind: 'map', text: 'Map dealt: terrain and numbers' }]);
    const ready = shuffleMap(g, { separateRed: false }).state;
    expect(describeChange(ready, startGame(ready))[0]).toMatchObject({ kind: 'start' });
  });
});

describe('ledger with undo, redo and replay', () => {
  it('undo takes entries off, redo puts the same ones back, and history copies leave the ledger out', () => {
    let session: Session = { state: full(), history: [], future: [] };
    session = act(session, (s) => placeBuilding(s, corner, 0));
    session = act(session, (s) => placeRoad(s, buildBoard('base').edges[0].key, 0));
    const ids = session.state.ledger!.map((e) => e.id);
    expect(ids).toHaveLength(2);
    expect(session.history.every((h) => h.ledger === undefined && typeof h.ledgerSize === 'number')).toBe(true);
    session = undo(undo(session));
    expect(session.state.ledger).toEqual([]);
    session = redo(session);
    expect(session.state.ledger!.map((e) => e.id)).toEqual(ids.slice(0, 1));
    session = redo(session);
    expect(session.state.ledger!.map((e) => e.id)).toEqual(ids);
  });

  it('a new change after undo starts a new branch; the old entry is gone', () => {
    let session: Session = { state: full(), history: [], future: [] };
    session = act(session, (s) => placeBuilding(s, corner, 0));
    const first = session.state.ledger![0].id;
    session = act(undo(session), (s) => placeBuilding(s, corner, 2));
    expect(session.state.ledger).toHaveLength(1);
    expect(session.state.ledger![0].id).not.toBe(first);
    expect(session.ledgerAhead).toBeUndefined();
  });

  it('matches entries to saved versions, skipping undone branches', () => {
    const ledger = ['a', 'b', 'c', 'd'].map((id) => ({ id, at: 0, kind: 'map' as const }));
    const versions = [
      { v: 1, last: 'a', at: 0 },
      { v: 2, last: 'x', at: 0 }, // an undone branch
      { v: 3, last: 'c', at: 0 }, // b and c saved together
      { v: 4, last: 'c', at: 0 }, // same point again (undo, redo)
    ];
    expect(frameVersions(ledger, versions)).toEqual([1, 4, 4, null]);
  });
});
