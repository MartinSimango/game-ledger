# Game Ledger

**An open-source ledger for in-person games like Catan and Scrabble.** MIT licensed.

Game Ledger is an in-person companion for games like Catan and Scrabble. It sits beside your real board, with your own dice, cards and tiles. It writes the game down and keeps the score, so nothing gets missed or miscounted, and anyone can open the ledger to settle "wait, did I get paid for that 8?" or "how many was that word?". The game can be **replayed** afterwards, board and all. The game master picks Catan or Scrabble when they start a game, and more games can be added later.

**▶ Use it now: https://martinsimango.github.io/game-ledger/play/**. No install, no account, works on your phone.

**💻 Play together: [get the desktop app](docs/DESKTOP.md)** for Mac, Windows or Linux. It hosts the game, and everyone follows on their own phone.

In-person play is the whole point: the screen is a notepad beside the board, not a replacement for it. Turning the board and the 3D view are there so each person can see it from where they sit. It **doesn't track anyone's hand, rack or the bag**: those stay secret at the table, so the ledger records what happened, not what's hidden.

## Contents

- [Games](#games)
- [Groups](#groups)
- [What every game has](#what-every-game-has)
- [Run it locally](#run-it-locally)
  - [Play together on your local network](#play-together-on-your-local-network)
- [Disclaimer](#disclaimer)
- [License](#license)

## Games

- [Catan](docs/games/catan/README.md)
- [Scrabble](docs/games/scrabble/README.md)

More games can be added later.

## Groups

A group is the people you play with regularly, like your family or your Friday night friends. Game Ledger remembers a group's **permanent players** and **every game you finish together**, so you can look back at old games, replay them, and see each player's **stats**: wins, Scrabble and Catan numbers, and head to head. Groups are optional: a one-off game needs none.

**[How groups work →](docs/GROUPS.md)**

## What every game has

- A **ledger** everyone can read, and **replay** of the whole game.
- A **game master** who enters the moves, with **invite links and a QR code** so players watch live on their own phones. Passwords are optional: skip them at your own table.
- **Undo and redo** while you play, **End game** with a recorded winner, and saving that survives a refresh.

**[Features every game has →](docs/FEATURES.md)**

## Run it locally

Requires Node 20.19+ or 22.12+. The sync server also needs [Rust](https://rustup.rs).

```bash
git clone https://github.com/MartinSimango/game-ledger.git
cd game-ledger
npm install
npm run dev          # http://localhost:5173
```

To use your local copy on a phone, run `npm run dev -- --host` and open the address it prints from a phone on the same Wi-Fi.

```bash
npm test             # unit tests (Vitest)
npm run build        # type-check + production build into dist/
cargo test           # the sync server's unit tests
npm run test:api     # the sync server's API, tested from the outside
```

### Play together on your local network

The easiest way is the [desktop app](docs/DESKTOP.md). To run the server yourself, you need Node and Rust, but no Docker or database service: games are saved in a SQLite file. The first start takes a few minutes while Rust builds the server.

```bash
npm start            # production build + server on port 5173
```

Open `http://<this computer's IP>:5173` (on macOS, `ipconfig getifaddr en0` prints the IP), tap **Start a new game**, and use **Invite** to get everyone else in.

- **Where games are saved:** `~/.game-ledger/game-ledger.db`. Set `GAME_LEDGER_DATA_DIR` to keep it somewhere else, for example `GAME_LEDGER_DATA_DIR=/data npm start`. An older `~/.hex-ledger` folder (and `HEX_LEDGER_DATA_DIR`) is moved or read automatically. The folder is created private to your user, because the file holds password hashes.
- **Back up:** copy the folder while the server is stopped, or run `sqlite3 ~/.game-ledger/game-ledger.db ".backup backup.db"` while it's running. **Delete every game:** stop the server and remove the folder.
- Passwords are stored salted and hashed (scrypt), and repeated wrong guesses are slowed down. Passwords are optional for a game or a group; one without a password can be changed by anyone who knows its code, so skip them only at your own table. The connection is plain HTTP, so it's meant for your own Wi-Fi at the table, not the internet.
- The password in an invite link sits after `#`, so it's never sent to the server or written to its logs, and it's removed from the address bar once you've joined.
- Games saved before game masters existed show **Become the game master** the first time they're opened: set the two passwords and carry on with the same board.
- **Coming from the Postgres version?** Import your games with [v0.11.0](https://github.com/MartinSimango/game-ledger/tree/v0.11.0#play-together-on-your-local-network), the last version with the import command, then carry on with this one. It uses the same SQLite file.

**Trying changes on other devices:** `npm run dev:lan` runs a dev server at `http://<this computer's IP>:5001` with live reload and its **own database** (`~/.game-ledger-dev`), so it can run alongside the real game on 5173 without touching it. Pages on 5001 reload whenever the app's code changes; restart the command after changing the server (`crates/server`). (Port 5000 is taken by macOS's AirPlay Receiver.)

**Developing:** `npm run dev:sync` runs a separate dev server on `http://localhost:5199` with live reload, backed by its own sync server on port 3099. It never touches the LAN port, so code changes don't reload anyone's game. Set `GAME_LEDGER_DATA_DIR` to give it its own data folder.

Contributions are welcome.

## Disclaimer

Game Ledger is an unofficial fan project. It is not affiliated with, endorsed by, or sponsored by CATAN GmbH, CATAN Studio, Hasbro or Mattel. CATAN is a trademark of CATAN GmbH. SCRABBLE is a registered trademark of Hasbro, Inc. in the United States and Canada and of Mattel, Inc. elsewhere. This project contains no official artwork, rules text or word lists. You need your own copy of each game to play.

## License

[MIT](LICENSE) © 2026 Martin Simango
