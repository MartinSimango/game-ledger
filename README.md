# Hex Ledger

**An open-source ledger for hex-tile settling board games, played in person.** MIT licensed.

Hex Ledger is designed as an in-person companion ledger for games like Catan.

**▶ Use it now: https://martinsimango.github.io/hex-ledger/**. No install, no account, works on your phone.

You play on your real board, with real dice and real cards. Hex Ledger sits beside the table and **writes the game down**: every roll and who received what, every settlement, city, road and harbor, every robber move and award. So nobody has to rely on memory, and **no resource card gets missed or miscounted**. Anyone can open the ledger to settle "wait, did I get paid for that 8?", and the game can be **replayed** afterwards, board and all.

It keeps the in-person feel on purpose. It **doesn't track anyone's hand or the bank**: cards stay secret at the table, so the ledger records what each roll *produced*, not what's in anyone's hand. That also means a replay shows the board, rolls and payouts, not hands.

![The board in 2D: roads, harbors, settlements and cities, with the hexes that paid out on a roll of 10 highlighted](docs/board-2d.png)

![The same game in 3D, which you can spin and zoom](docs/board-3d.png)

## Contents

- [Features](#features)
- [Run it locally](#run-it-locally)
  - [Play together on your local network](#play-together-on-your-local-network)
- [Disclaimer](#disclaimer)
- [License](#license)

## Features

Everything is described on the [features page](docs/FEATURES.md):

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
git clone https://github.com/MartinSimango/hex-ledger.git
cd hex-ledger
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

- **Where games are saved:** `~/.hex-ledger/hex-ledger.db`. Set `HEX_LEDGER_DATA_DIR` to keep it somewhere else, for example `HEX_LEDGER_DATA_DIR=/data npm start`. The folder is created private to your user, because the file holds password hashes.
- **Back up:** copy the folder while the server is stopped, or run `sqlite3 ~/.hex-ledger/hex-ledger.db ".backup backup.db"` while it's running. **Delete every game:** stop the server and remove the folder.
- Passwords are stored salted and hashed (scrypt), and repeated wrong guesses are slowed down. The connection is plain HTTP, so it's meant for your own Wi-Fi at the table, not the internet.
- The password in an invite link sits after `#`, so it's never sent to the server or written to its logs, and it's removed from the address bar once you've joined.
- Games saved before game masters existed show **Become the game master** the first time they're opened: set the two passwords and carry on with the same board.
- **Coming from the Postgres version?** With the old database container still running, stop the server and run `npm run import:postgres -- postgres://settlers:settlers@127.0.0.1:5434/settlers`. It copies every game and its replay history into the SQLite file, and refuses to write into a folder that already has games.

**Trying changes on other devices:** `npm run dev:lan` runs a dev server at `http://<this computer's IP>:5001` with live reload and its **own database** (`~/.hex-ledger-dev`), so it can run alongside the real game on 5173 without touching it. Pages on 5001 reload whenever the code changes. (Port 5000 is taken by macOS's AirPlay Receiver.)

**Developing:** `npm run dev:sync` runs a separate dev server on `http://localhost:5199` with live reload, backed by its own sync server on port 3099. It never touches the LAN port, so code changes don't reload anyone's game. Set `HEX_LEDGER_DATA_DIR` to give it its own data folder.

Contributions are welcome.

## Disclaimer

Hex Ledger is an unofficial fan project. It is not affiliated with, endorsed by, or sponsored by CATAN GmbH or CATAN Studio. CATAN is a trademark of CATAN GmbH. This project contains no official artwork or rules text. You need your own copy of the game to play.

## License

[MIT](LICENSE) © 2026 Martin Simango
