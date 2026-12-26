# Settlers Counter

**An open-source, vibe-coded resource counter for CATAN-style board games.** MIT licensed.

**▶ Use it now: https://martinsimango.github.io/settlers-counter/**. No install, no account, works on your phone.

You play on your real board with real dice. Settlers Counter answers one question every turn: **"what does everyone get for this roll?"** Copy your board in once, add settlements and cities as players build them, and tap the number each time someone rolls.

It's a counter, not a game. It deliberately **doesn't track anyone's hand or the bank**: resources are secret at the table, so the app only shows what each roll produces and assumes the bank never runs out.

![Settlers Counter after rolling an 8: the producing hexes are highlighted and each player's payout is listed](docs/screenshot.png)

> Built with [Claude Code](https://claude.com/claude-code): the code was written by prompting, then checked by tests and by driving the app in a browser.

## Features

### Board setup
- **Two boards:** the standard 19-hex board for 2–4 players, and the 30-hex board for 5–6 players.
- **Starts blank.** You copy your real table into it, so any layout works.
- **Keyboard entry:** type a letter, press `Tab`, type the number, press `Enter`. Enter saves the hex and moves to the next one, row by row.
  - Letters: `W` wood (or `L`), `B` brick (or `C`), `S` sheep, `G` wheat (grain), `O` ore, `D` desert.
  - Three modes: **Letter + number**, **Letters only** or **Numbers only**. Lay out all the tiles first and do the number tokens in a second pass, just like at the table. Numbers-only mode skips deserts.
  - `Tab` skips a hex and `Shift+Tab` goes back. Typing you haven't saved can't be lost by accident: press `Enter` to save it or `Esc` to undo it.
  - Mistakes are caught (unknown letters, a 7 token, numbers outside 2–12).
- **Tap entry:** on a phone or tablet, tap a hex and pick its terrain and number from buttons.
- **Tile counts:** counters show how many of each terrain and number a standard set has, so you notice when one is missing or doubled.

![Entering the map in letters-only mode](docs/map-entry.png)

### Board view
- **Rotate the board** to match your side of the table: ↺ / ↻ turn it 15° at a time, or type any angle in the degrees box and press `Enter` (`↑` / `↓` nudge it by 1°). The rotation is per device and never synced, so everyone can turn their own screen. Numbers and pieces stay upright.

### Building
- Tap a corner to place a **settlement**, tap it again to upgrade it to a **city**. Pieces take their player's colour.
- **Remove** mode turns a city back into a settlement, then removes the settlement.
- **Distance rule enforced:** corners you can't build on are dimmed, and tapping one tells you why.
- **"Allow distance-rule breaks"** checkbox: if an illegal placement already happened at the table and nobody noticed, you can copy it in anyway. Pieces that break the rule get a dashed red ring.

### Rolling
- **Number pad from 2 to 12:** tap what was rolled.
- **Payout card:** shows what each player collects. Settlements get 1, cities get 2.
- **Rolled number highlighted:** matching tokens turn gold and pulse, the hexes that pay glow, and the rest of the board fades back.
- **Robber:** a hex with the robber on it pays nothing, and the payout card shows who it blocked. On a 7 you're asked to move the robber.
- **Roll log:** what each roll paid out, plus a chart of how often each number has come up.

### Stats tab
- **Most rolled numbers:** a chart of how often each number has come up, with what fair dice would have produced so far, plus totals for rolls, the most rolled number and sevens.
- **Who gains on each roll:** a grid of what every player would collect on each number with the board as it stands (robber included). Each player's best number is outlined, there's a best number for the whole table, and an average number of cards per dice roll for each player. Hover over or tap a cell for the resource breakdown.

### Live sync (optional)
- Run the small sync server on one computer and **every phone, tablet and laptop on your Wi-Fi shares the same game**. A roll tapped on any device shows the payout card on all of them, and so do builds, robber moves and undo.
- The shared game is kept in **PostgreSQL (in Docker)**, so it survives restarts.
- The first device to connect uploads its saved game, so a map you've already entered isn't lost.
- A badge in the header shows **Live · N devices**, or **This device only** when there's no server (for example on GitHub Pages).

### Housekeeping
- **Undo** for your last 50 actions, shared between devices when live sync is on.
- **Auto-save:** the game is stored in your browser, so a refresh or a closed tab doesn't lose it.
- **Works on phones, tablets and laptops.**

### Deliberately left out
- **Hands and the bank.** Players keep their cards secret, so the app doesn't count them, and the bank is treated as unlimited.
- **Roads, trading, dev cards, victory points.** None of these change what a roll produces.

## Run it locally

Requires Node 18+.

```bash
git clone https://github.com/MartinSimango/settlers-counter.git
cd settlers-counter
npm install
npm run dev          # http://localhost:5173
```

To use your local copy on a phone, run `npm run dev -- --host` and open the address it prints from a phone on the same Wi-Fi.

```bash
npm test             # unit tests (Vitest)
npm run build        # type-check + production build into dist/
```

### Live sync on your local network

Needs Docker (Docker Desktop or OrbStack).

```bash
npm run dev:sync     # starts Postgres in Docker, the sync server and the app
```

Then open `http://<this computer's IP>:5173` on every device on the same Wi-Fi. On macOS, `ipconfig getifaddr en0` prints the IP.

- **Open it on the device that already has your map first.** If the server has no game yet, that device's saved game becomes the shared one.
- `npm start` does the same with a production build (one Node process serves the app and the sync API on port 5173).
- Postgres listens on `127.0.0.1:5434` only. Devices talk to the Node server, never to the database directly.
- There's no login: **anyone on your network who opens the address can change the game.** It's meant for your own Wi-Fi at the table, not the internet.
- To wipe the shared game, press **New game**, or delete the data with `docker compose down -v`.
- **Your game is never replaced silently.** If a device receives a *different* game from the one it has saved (say, someone started a new game elsewhere), it keeps its own as a backup and shows a banner with **Use this device's game for everyone**. That can be undone too.
- To try things out without touching the real game, run a second server on its own game slot, e.g. `npm run build && GAME_ID=test PORT=3099 STATIC_DIR=dist node server/index.ts`, and open port 3099.

## How it's built

Vanilla TypeScript and Vite, with the board drawn as SVG. There's no UI framework. The optional sync server is a single Node file (run as TypeScript directly by Node) with Postgres behind it.

```
src/
  board/       hex layouts and geometry (corner sharing and adjacency for the distance rule)
  engine/      pure game logic: production, actions, undo, keyboard entry
  ui/          board renderer and panels
  sync.ts      live sync client: load, push with version check, receive updates (SSE)
  main.ts      app state and event handling
server/
  index.ts     sync server: one shared game in Postgres, pushed to all browsers over SSE
docker-compose.yml   Postgres for the sync server
tests/         Vitest specs for the engine
```

Every save sends the version it was based on. If another device saved first, the server refuses (HTTP 409) and the device switches to the newer game, so two people tapping at once never overwrite each other silently.

The game logic in `src/engine/` doesn't touch the DOM. Every action takes a state and returns a new one, which makes undo and testing straightforward.

## Releases and commits

- Commits follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `ci:` …). A [pre-commit](https://pre-commit.com/) hook checks commit messages and lints the workflows: run `pre-commit install --hook-type commit-msg` once after cloning.
- **CI** runs the tests and build on every push and pull request.
- When CI passes on `main`, [semantic-release](https://github.com/semantic-release/semantic-release) works out the next version from the commit messages, tags it (`v0.x.y`), publishes a GitHub release and updates [CHANGELOG.md](CHANGELOG.md).
- The app is then rebuilt and deployed to **GitHub Pages**.

## Similar projects

| Project | What it does |
|---|---|
| [noahhi/catanapp](https://noahhi.github.io/catanapp) | Android app that records each player's expected and actual resource gain from their settlements. The closest in spirit; focused on stats. |
| [uxjulia/catan-tracker](https://gh.r-mj.com/uxjulia/catan-tracker) | Web app that maps tiles to numbers and logs what each roll produced, with a roll chart. Tracks tiles, not each player's share. |
| [owanturist/catanstat](https://awesome.ecosyste.ms/projects/github.com%2Fowanturist%2Fcatanstat) | Game statistics tracker (TypeScript). |
| [psalaets/catally](https://github.com/psalaets/catally) | Tap the number token each time it's rolled, and it graphs the results. |
| [Catanatron](https://pypi.org/project/catanatron) | Python game engine with a strong AI player. A full game, not a table companion. |
| [JSettlers2](https://github.com/jdmonin/JSettlers2) | Long-running Java client and server for playing online against people or AI. |

Contributions are welcome.

## Disclaimer

Settlers Counter is an unofficial fan project. It is not affiliated with, endorsed by, or sponsored by CATAN GmbH or CATAN Studio. CATAN is a trademark of CATAN GmbH. This project contains no official artwork or rules text. You need your own copy of the game to play.

## License

[MIT](LICENSE) © 2026 Martin Simango
