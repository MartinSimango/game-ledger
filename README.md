# Game Ledger

**An open-source ledger for in-person games like Catan and Scrabble.** MIT licensed.

Game Ledger is an in-person companion for games like Catan and Scrabble. It sits beside your real board, with your own dice, cards and tiles. It writes the game down and keeps the score, so nothing gets missed or miscounted, and anyone can open the ledger to settle "wait, did I get paid for that 8?" or "how many was that word?". The game can be **replayed** afterwards, board and all. The game master picks Catan or Scrabble when they start a game, and more games can be added later.

**▶ Use it now: https://martinsimango.github.io/game-ledger/**. No install, no account, works on your phone.

In-person play is the whole point: the screen is a notepad beside the board, not a replacement for it. Turning the board and the 3D view are there so each person can see it from where they sit. It **doesn't track anyone's hand, rack or the bag**: those stay secret at the table, so the ledger records what happened, not what's hidden.

## Contents

- [Games](#games)
- [What every game has](#what-every-game-has)
- [Run it locally](#run-it-locally)
  - [Play together on your local network](#play-together-on-your-local-network)
- [Disclaimer](#disclaimer)
- [License](#license)

## Games

### Catan

Hex-tile settling for 2–6 players. You copy your real board into the app (or deal a random one), then the game master taps in every build, road and roll. Game Ledger works out who collects what on each roll (robber included), counts points and the longest road, shows who can trade at which harbor, and charts how the dice have behaved. The board can be turned to face you and viewed in 3D.

**[Catan page, with screenshots and the full feature list →](docs/games/catan/README.md)**

### Scrabble

A 15×15 board for 2–4 players. Tap a square, type the new tiles, and see the words and score before you play: premium squares, cross-words, blanks and the 50-point bingo are all counted. Challenges, passes, a house rule for swapping blanks, rack penalties at the end, and stats are covered. The board can be turned to face you and viewed in 3D.

**[Scrabble page, with screenshots and the full feature list →](docs/games/scrabble/README.md)**

## What every game has

- A **ledger** everyone can read, and **replay and rewind** of the whole game.
- A **game master** who enters the moves, with **invite links and a QR code** so players watch live on their own phones. Passwords are optional: skip them at your own table.
- **Groups**: the people you play with regularly, with a **history of finished games** to look back at and replay (finished games can't be changed), **permanent players** you pick when starting a game, and their **stats** (wins, Scrabble and Catan numbers, head to head). **[How groups work →](docs/GROUPS.md)**
- **Undo and redo** while you play, **End game** with a recorded winner, and saving that survives a refresh.

**[Features every game has →](docs/FEATURES.md)**

## Run it locally

Requires Node 18+ (Node 22.13+ for the sync server, which uses Node's built-in SQLite).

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
```

### Play together on your local network

No Docker or database service needed: games are saved in a SQLite file, using the SQLite built into Node.

```bash
npm start            # production build + server on port 5173
```

Open `http://<this computer's IP>:5173` (on macOS, `ipconfig getifaddr en0` prints the IP), tap **Start a new game**, and use **Invite** to get everyone else in.

- **Where games are saved:** `~/.game-ledger/game-ledger.db`. Set `GAME_LEDGER_DATA_DIR` to keep it somewhere else, for example `GAME_LEDGER_DATA_DIR=/data npm start`. An older `~/.hex-ledger` folder (and `HEX_LEDGER_DATA_DIR`) is moved or read automatically. The folder is created private to your user, because the file holds password hashes.
- **Back up:** copy the folder while the server is stopped, or run `sqlite3 ~/.game-ledger/game-ledger.db ".backup backup.db"` while it's running. **Delete every game:** stop the server and remove the folder.
- Passwords are stored salted and hashed (scrypt), and repeated wrong guesses are slowed down. Passwords are optional for a game or a group; one without a password can be changed by anyone who knows its code, so skip them only at your own table. The connection is plain HTTP, so it's meant for your own Wi-Fi at the table, not the internet.
- The password in an invite link sits after `#`, so it's never sent to the server or written to its logs, and it's removed from the address bar once you've joined.
- Games saved before game masters existed show **Become the game master** the first time they're opened: set the two passwords and carry on with the same board.
- **Coming from the Postgres version?** With the old database container still running, stop the server and run `npm run import:postgres -- postgres://settlers:settlers@127.0.0.1:5434/settlers`. It copies every game and its replay history into the SQLite file, and refuses to write into a folder that already has games.

**Trying changes on other devices:** `npm run dev:lan` runs a dev server at `http://<this computer's IP>:5001` with live reload and its **own database** (`~/.game-ledger-dev`), so it can run alongside the real game on 5173 without touching it. Pages on 5001 reload whenever the code changes. (Port 5000 is taken by macOS's AirPlay Receiver.)

**Developing:** `npm run dev:sync` runs a separate dev server on `http://localhost:5199` with live reload, backed by its own sync server on port 3099. It never touches the LAN port, so code changes don't reload anyone's game. Set `GAME_LEDGER_DATA_DIR` to give it its own data folder.

Contributions are welcome.

## Disclaimer

Game Ledger is an unofficial fan project. It is not affiliated with, endorsed by, or sponsored by CATAN GmbH, CATAN Studio, Hasbro or Mattel. CATAN is a trademark of CATAN GmbH. SCRABBLE is a registered trademark of Hasbro, Inc. in the United States and Canada and of Mattel, Inc. elsewhere. This project contains no official artwork, rules text or word lists. You need your own copy of each game to play.

## License

[MIT](LICENSE) © 2026 Martin Simango
