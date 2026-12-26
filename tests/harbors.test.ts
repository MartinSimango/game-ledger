import { describe, expect, it } from 'vitest';
import { buildBoard, isCoastal } from '../src/board/geometry';
import { placeBuilding, setHarbor, toggleHarbor } from '../src/engine/actions';
import { harborAccess } from '../src/engine/harbors';
import { game } from './helpers';

const g = buildBoard('base');
const coast = g.edges.filter(isCoastal);
const inland = g.edges.find((e) => !isCoastal(e))!;

describe('harbors', () => {
  it('only go on coastal edges', () => {
    const s = game();
    expect(setHarbor(s, inland.key, 'any')).toBe(s);
    expect(setHarbor(s, coast[0].key, 'any').harbors).toEqual({ [coast[0].key]: 'any' });
  });

  it('tapping with the same kind removes it; another kind replaces it', () => {
    let s = toggleHarbor(game(), coast[0].key, 'wood');
    expect(s.harbors?.[coast[0].key]).toBe('wood');
    s = toggleHarbor(s, coast[0].key, 'ore');
    expect(s.harbors?.[coast[0].key]).toBe('ore');
    s = toggleHarbor(s, coast[0].key, 'ore');
    expect(s.harbors?.[coast[0].key]).toBeUndefined();
  });

  it('a settlement or city on either corner gives access, listed 3:1 first', () => {
    let s = game();
    s = setHarbor(s, coast[0].key, 'sheep');
    s = setHarbor(s, coast[10].key, 'any');
    s = { ...s, allowDistanceBreak: true };
    s = placeBuilding(s, coast[0].b, 1);
    s = placeBuilding(s, coast[10].a, 1);
    s = placeBuilding(placeBuilding(s, coast[10].b, 2), coast[10].b, 2); // city
    const access = harborAccess(s);
    expect(access[0]).toEqual([]);
    expect(access[1]).toEqual(['any', 'sheep']);
    expect(access[2]).toEqual(['any']);
  });
});
