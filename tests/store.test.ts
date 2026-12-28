import { beforeEach, describe, expect, it } from 'vitest';

function fakeStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  };
}

let store: typeof import('../src/store');

beforeEach(async () => {
  (globalThis as unknown as { localStorage: Storage }).localStorage = fakeStorage();
  (globalThis as unknown as { sessionStorage: Storage }).sessionStorage = fakeStorage();
  store = await import('../src/store');
});

describe('storage with the old names', () => {
  it('still reads what earlier versions saved (credentials, settings)', () => {
    localStorage.setItem('settlers-counter/games', '{"abc":{"password":"x"}}');
    localStorage.setItem('roll-ledger/v1', 'very old');
    expect(store.local.get('games')).toBe('{"abc":{"password":"x"}}');
    expect(store.local.get('v1')).toBe('very old');
    expect(store.local.get('missing')).toBeNull();
  });

  it('the new name wins, and writes use it without touching the old key', () => {
    localStorage.setItem('settlers-counter/tilt-deg', '10');
    store.local.set('tilt-deg', '40');
    expect(store.local.get('tilt-deg')).toBe('40');
    expect(localStorage.getItem('game-ledger/tilt-deg')).toBe('40');
    expect(localStorage.getItem('settlers-counter/tilt-deg')).toBe('10');
  });

  it('remove clears every name so an old copy cannot come back', () => {
    localStorage.setItem('settlers-counter/v1', 'old');
    store.local.set('v1', 'new');
    store.local.remove('v1');
    expect(store.local.get('v1')).toBeNull();
  });

  it('works for session storage too', () => {
    sessionStorage.setItem('settlers-counter/just-created', 'g1');
    expect(store.session.get('just-created')).toBe('g1');
  });
});
