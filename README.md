# Game Ledger

**An open-source ledger for games played in person.** MIT licensed.

Game Ledger is designed as an in-person companion for games like Catan and Scrabble: it sits beside the table, writes the game down and keeps the score, so nothing gets missed or miscounted. It starts with two games, and the game master picks one when they start:

- **Catan** (hex-tile settling): every roll and who received what, every settlement, city, road and harbor, every robber move and award.
- **Scrabble**: a board that scores each word for you, including premium squares, cross-words, blanks and the 50-point bingo.

**▶ Use it now: https://martinsimango.github.io/game-ledger/**. No install, no account, works on your phone.

You play on your real board, with your own dice, cards and tiles. Anyone can open the ledger to settle "wait, did I get paid for that 8?" or "how many was that word?", and the game can be **replayed** afterwards, board and all.

In-person play is the whole point: the screen is a notepad beside the board, not a replacement for it. Rotating and 3D views are there so each person can see the board from where they sit. It keeps the in-person feel on purpose. It **doesn't track anyone's hand, rack or the bank**: those stay secret at the table, so the ledger records what happened, not what's hidden. A replay shows the board, rolls, words and scores, not hands.

![Catan in 2D: roads, harbors, settlements and cities, with the hexes that paid out on a roll of 10 highlighted](docs/board-2d.png)

![Catan in 3D, which you can spin and zoom](docs/board-3d.png)

![Scrabble: tap a square, type the new tiles, and see the words and score before you play](docs/scrabble.png)

![The same Scrabble game in 3D, which everyone can spin and zoom](docs/scrabble-3d.png)

## Contents

- [Games](#games)
- [Features](#features)
- [Run it locally](#run-it-locally)
  - [Play together on your local network](#play-together-on-your-local-network)
- [Disclaimer](#disclaimer)
- [License](#license)

## Games

| | Catan | Scrabble |
|---|---|---|
| Players | 2–6 | 2–4 |
| The game master enters | builds, roads, rolls, robber | words, passes, challenges |
| Worked out for you | payouts per roll, points, longest road, harbor access | word and cross-word scores, premium squares, bingos, rack penalties, blank swaps |
| Board | 2D (turnable) and 3D, with a random map option | 15×15, 2D (turnable) and 3D, with a live score preview |

## Features

Everything is described on the [features page](docs/FEATURES.md):

- [Choosing a game](docs/FEATURES.md#choosing-a-game)
- [Scrabble](docs/FEATURES.md#scrabble)
- [Ledger and replay](docs/FEATURES.md#ledger-and-replay)
- [Board setup](docs/FEATURES.md#board-setup)
- [Board view](docs/FEATURES.md#board-view)
- [Building](docs/FEATURES.md#building)
- [Roads and harbors (optional)](docs/FEATURES.md#roads-and-harbors-optional)
- [Rolling](docs/FEATURES.md#rolling)
- [Stats tab](docs/FEATURES.md#stats-tab)
- [Points](docs/FEATURES.md#points)
- [Game master and players (with the sync server)](docs/FEATURES.md#game-master-and-players-with-the-sync-server)
- [Housekeeping](docs/FEATURES.md#housekeeping)
- [Deliberately left out](docs/FEATURES.md#deliberately-left-out)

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
- Passwords are stored salted and hashed (scrypt), and repeated wrong guesses are slowed down. The connection is plain HTTP, so it's meant for your own Wi-Fi at the table, not the internet.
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
