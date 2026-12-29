import { describe, expect, it } from 'vitest';
import { AttemptLimiter, hashSecret, isValidGameId, newGameId, OPEN_SECRET, verifySecret } from '../server/auth';

describe('server auth helpers', () => {
  it('hashes passwords with a salt and verifies them', async () => {
    const a = await hashSecret('brick-73');
    const b = await hashSecret('brick-73');
    expect(a).not.toBe(b); // different salts
    expect(a).not.toContain('brick-73');
    expect(await verifySecret('brick-73', a)).toBe(true);
    expect(await verifySecret('brick-74', a)).toBe(false);
    expect(await verifySecret('', a)).toBe(false);
    expect(await verifySecret('brick-73', null)).toBe(false);
    expect(await verifySecret('brick-73', 'garbage')).toBe(false);
  });

  it('makes short, readable game ids', () => {
    const id = newGameId();
    expect(id).toMatch(/^[a-hj-km-np-z2-9]{6}$/);
    expect(isValidGameId(id)).toBe(true);
    expect(isValidGameId('default')).toBe(true);
    expect(isValidGameId('../etc')).toBe(false);
  });

  it('blocks after too many wrong passwords, then lets up', () => {
    const lim = new AttemptLimiter(3, 1000);
    for (let i = 0; i < 3; i++) lim.fail('ip:game', 0);
    expect(lim.blocked('ip:game', 10)).toBe(true);
    expect(lim.blocked('other', 10)).toBe(false);
    expect(lim.blocked('ip:game', 2000)).toBe(false);
    lim.fail('x', 0);
    lim.succeed('x');
    expect(lim.blocked('x', 1)).toBe(false);
  });
});

describe('open (no password)', () => {
  it('an open record accepts anything, including nothing', async () => {
    expect(await verifySecret('whatever', OPEN_SECRET)).toBe(true);
    expect(await verifySecret('', OPEN_SECRET)).toBe(true);
    expect(await verifySecret(undefined, OPEN_SECRET)).toBe(true);
  });
  it('a real hash still needs the right password, and nothing is open by accident', async () => {
    const hash = await hashSecret('right');
    expect(await verifySecret('right', hash)).toBe(true);
    expect(await verifySecret('', hash)).toBe(false);
    expect(await verifySecret('right', null)).toBe(false);
    expect(await verifySecret('open', hash)).toBe(false);
  });
});
