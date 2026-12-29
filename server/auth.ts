import { randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

/**
 * Stored in place of a password hash when the game master chose "no password": whoever can reach
 * the server may then act on that game (or group). Meant for your own table, on your own network.
 */
export const OPEN_SECRET = 'open';

/** Hash a password as "scrypt$<salt hex>$<hash hex>". */
export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(secret, salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export async function verifySecret(secret: string | undefined | null, stored: string | null): Promise<boolean> {
  if (stored === OPEN_SECRET) return true;
  if (!secret || !stored) return false;
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scrypt(secret, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

// No look-alike characters (0/o, 1/l/i), so codes are easy to read out loud.
const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function newGameId(length = 6): string {
  return Array.from({ length }, () => ID_ALPHABET[randomInt(ID_ALPHABET.length)]).join('');
}

export function isValidGameId(id: string): boolean {
  return /^[a-z0-9-]{1,40}$/.test(id);
}

/**
 * Simple brute-force guard: after `limit` wrong passwords for the same key within
 * `windowMs`, further attempts are refused until the window passes.
 */
export class AttemptLimiter {
  private failures = new Map<string, { count: number; since: number }>();
  private limit: number;
  private windowMs: number;

  constructor(limit = 10, windowMs = 60_000) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  blocked(key: string, now = Date.now()): boolean {
    const f = this.failures.get(key);
    if (!f) return false;
    if (now - f.since > this.windowMs) {
      this.failures.delete(key);
      return false;
    }
    return f.count >= this.limit;
  }

  fail(key: string, now = Date.now()) {
    const f = this.failures.get(key);
    if (!f || now - f.since > this.windowMs) this.failures.set(key, { count: 1, since: now });
    else f.count++;
  }

  succeed(key: string) {
    this.failures.delete(key);
  }
}
