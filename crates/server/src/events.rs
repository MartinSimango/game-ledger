//! Live updates: who is watching which game.

use std::collections::HashMap;

use tokio::sync::mpsc::{Receiver, Sender, channel};

/// Messages that may wait for a slow device. One that falls further behind is disconnected; its browser
/// reconnects by itself and gets the latest game.
const BACKLOG: usize = 64;

#[derive(Default)]
pub struct Events {
    viewers: HashMap<String, Vec<(u64, Sender<String>)>>,
    next_id: u64,
}

impl Events {
    /// Add a viewer, whose first message is `first`. Everyone watching is told the new count.
    pub fn join(&mut self, game: &str, first: &str) -> (u64, Receiver<String>) {
        let (tx, rx) = channel(BACKLOG);
        let _ = tx.try_send(frame(first));
        self.next_id += 1;
        self.viewers.entry(game.to_owned()).or_default().push((self.next_id, tx));
        self.announce(game);
        (self.next_id, rx)
    }

    pub fn leave(&mut self, game: &str, id: u64) {
        let Some(list) = self.viewers.get_mut(game) else { return };
        let before = list.len();
        list.retain(|(i, _)| *i != id);
        if list.is_empty() {
            self.viewers.remove(game);
        } else if list.len() != before {
            self.announce(game);
        }
    }

    /// Send a JSON message to everyone watching a game.
    pub fn broadcast(&mut self, game: &str, json: &str) {
        if self.send(game, &frame(json)) {
            self.announce(game);
        }
    }

    pub fn ping(&mut self) {
        let games: Vec<String> = self.viewers.keys().cloned().collect();
        for game in games {
            if self.send(&game, ": ping\n\n") {
                self.announce(&game);
            }
        }
    }

    fn announce(&mut self, game: &str) {
        // Dropping someone who can't keep up changes the count again.
        while let Some(n) = self.viewers.get(game).map(Vec::len) {
            if !self.send(game, &frame(&format!(r#"{{"type":"clients","clients":{n}}}"#))) {
                break;
            }
        }
    }

    /// Returns whether anyone had to be dropped.
    fn send(&mut self, game: &str, text: &str) -> bool {
        let Some(list) = self.viewers.get_mut(game) else { return false };
        let before = list.len();
        list.retain(|(_, tx)| tx.try_send(text.to_owned()).is_ok());
        let dropped = list.len() != before;
        if list.is_empty() {
            self.viewers.remove(game);
        }
        dropped
    }
}

fn frame(json: &str) -> String {
    format!("data: {json}\n\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_device_that_stops_reading_is_dropped_and_the_others_are_told() {
        let mut e = Events::default();
        let (_, _stuck) = e.join("g", "{}");
        let (_, mut ok) = e.join("g", "{}");
        let mut last = String::new();
        for i in 0..BACKLOG + 5 {
            e.broadcast("g", &i.to_string());
            while let Ok(m) = ok.try_recv() {
                last = if m.contains("clients") { m } else { last };
            }
        }
        assert!(last.contains(r#""clients":1"#), "{last}");
        assert_eq!(e.viewers["g"].len(), 1);
    }

    #[test]
    fn leaving_twice_is_harmless() {
        let mut e = Events::default();
        let (id, _rx) = e.join("g", "{}");
        e.leave("g", id);
        e.leave("g", id);
        assert!(e.viewers.is_empty());
    }
}
