//! Passwords, game codes and the guard against password guessing.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use rand::RngExt;
use scrypt::{Params, scrypt};
use subtle::ConstantTimeEq;
use tokio::sync::Semaphore;

/// Stored in place of a password hash when the game master chose "no password": whoever can reach
/// the server may then act on that game (or group). Meant for your own table, on your own network.
pub const OPEN_SECRET: &str = "open";

/// Each hash takes about 16 MB of memory while it runs, so only a few run at once.
static HASHING: Semaphore = Semaphore::const_new(4);

/// scrypt with N=16384, r=8, p=1: what the earlier Node server used, so its hashes still work.
async fn derive(secret: &str, salt: Vec<u8>, len: usize) -> Option<Vec<u8>> {
    let secret = secret.to_owned();
    let _permit = HASHING.acquire().await.ok()?;
    tokio::task::spawn_blocking(move || {
        let params = Params::new(14, 8, 1).ok()?;
        let mut out = vec![0u8; len];
        scrypt(secret.as_bytes(), &salt, &params, &mut out).ok()?;
        Some(out)
    })
    .await
    .ok()?
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(text: &str) -> Option<Vec<u8>> {
    if text.is_empty() || !text.len().is_multiple_of(2) || !text.is_ascii() {
        return None;
    }
    (0..text.len()).step_by(2).map(|i| u8::from_str_radix(&text[i..i + 2], 16).ok()).collect()
}

/// Hash a password as `scrypt$<salt hex>$<hash hex>`.
pub async fn hash_secret(secret: &str) -> Option<String> {
    let salt: [u8; 16] = rand::random();
    let hash = derive(secret, salt.to_vec(), 32).await?;
    Some(format!("scrypt${}${}", hex(&salt), hex(&hash)))
}

pub async fn verify_secret(secret: Option<&str>, stored: Option<&str>) -> bool {
    if stored == Some(OPEN_SECRET) {
        return true;
    }
    let (Some(secret), Some(stored)) = (secret.filter(|s| !s.is_empty()), stored) else { return false };
    let mut parts = stored.split('$');
    let (Some("scrypt"), Some(salt), Some(hash)) = (parts.next(), parts.next(), parts.next()) else {
        return false;
    };
    let (Some(salt), Some(expected)) = (unhex(salt), unhex(hash)) else { return false };
    match derive(secret, salt, expected.len()).await {
        Some(actual) => actual.ct_eq(&expected).into(),
        None => false,
    }
}

/// No look-alike characters (0/o, 1/l/i), so codes are easy to read out loud.
const ID_ALPHABET: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";

pub fn new_id(length: usize) -> String {
    let mut rng = rand::rng();
    (0..length).map(|_| ID_ALPHABET[rng.random_range(0..ID_ALPHABET.len())] as char).collect()
}

pub fn is_valid_id(id: &str) -> bool {
    (1..=40).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Simple brute-force guard: after `limit` wrong passwords for the same key within `window`,
/// further attempts are refused until the window passes.
pub struct AttemptLimiter {
    failures: HashMap<String, (u32, Instant)>,
    limit: u32,
    window: Duration,
}

impl AttemptLimiter {
    pub fn new(limit: u32, window: Duration) -> Self {
        Self { failures: HashMap::new(), limit, window }
    }

    pub fn blocked(&mut self, key: &str, now: Instant) -> bool {
        match self.failures.get(key) {
            None => false,
            Some((_, since)) if now.duration_since(*since) > self.window => {
                self.failures.remove(key);
                false
            }
            Some((count, _)) => *count >= self.limit,
        }
    }

    pub fn fail(&mut self, key: &str, now: Instant) {
        match self.failures.get_mut(key) {
            Some((count, since)) if now.duration_since(*since) <= self.window => *count += 1,
            _ => {
                self.failures.insert(key.to_owned(), (1, now));
            }
        }
    }

    pub fn succeed(&mut self, key: &str) {
        self.failures.remove(key);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn hashes_with_a_salt_and_verifies() {
        let a = hash_secret("brick").await.unwrap();
        let b = hash_secret("brick").await.unwrap();
        assert_ne!(a, b);
        assert!(!a.contains("brick"));
        assert!(verify_secret(Some("brick"), Some(&a)).await);
        assert!(!verify_secret(Some("Brick"), Some(&a)).await);
        assert!(!verify_secret(Some(""), Some(&a)).await);
        assert!(!verify_secret(None, Some(&a)).await);
        assert!(!verify_secret(Some("brick"), None).await);
        for broken in ["", "nonsense", "scrypt$zz$zz", "scrypt$00", "scrypt$00$", "md5$00$00", "scrypt$é$00"] {
            assert!(!verify_secret(Some("brick"), Some(broken)).await, "{broken}");
        }
    }

    #[tokio::test]
    async fn open_accepts_anything_and_nothing_is_open_by_accident() {
        assert!(verify_secret(None, Some(OPEN_SECRET)).await);
        assert!(verify_secret(Some("x"), Some(OPEN_SECRET)).await);
        let hash = hash_secret("open").await.unwrap();
        assert!(!verify_secret(None, Some(&hash)).await);
        assert!(!verify_secret(None, None).await);
    }

    #[test]
    fn ids_are_short_and_readable() {
        let id = new_id(6);
        assert_eq!(id.len(), 6);
        assert!(is_valid_id(&id));
        assert!(!id.contains(['0', 'o', '1', 'l', 'i']));
        for bad in ["", "ABC", "a b", "../x", &"a".repeat(41)] {
            assert!(!is_valid_id(bad), "{bad}");
        }
    }

    #[test]
    fn blocks_after_too_many_wrong_passwords_then_lets_up() {
        let mut l = AttemptLimiter::new(3, Duration::from_secs(1));
        let t = Instant::now();
        for _ in 0..3 {
            assert!(!l.blocked("k", t));
            l.fail("k", t);
        }
        assert!(l.blocked("k", t));
        assert!(!l.blocked("other", t));
        assert!(!l.blocked("k", t + Duration::from_millis(1001)));
        l.fail("k", t);
        l.succeed("k");
        l.fail("k", t);
        assert!(!l.blocked("k", t));
    }
}
