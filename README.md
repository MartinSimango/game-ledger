# Hex Ledger

**An open-source, vibe-coded ledger for hex-tile settling board games, played in person.** MIT licensed. *(Formerly "Settlers Counter".)*

**▶ Use it now: https://martinsimango.github.io/hex-ledger/**. No install, no account, works on your phone.

You play on your real board, with real dice and real cards. Hex Ledger sits beside the table and **writes the game down**: every roll and who received what, every settlement, city, road and harbor, every robber move and award. So nobody has to rely on memory, and **no resource card gets missed or miscounted**. Anyone can open the ledger to settle "wait, did I get paid for that 8?", and the game can be **replayed** afterwards, board and all.

It keeps the in-person feel on purpose. It **doesn't track anyone's hand or the bank**: cards stay secret at the table, so the ledger records what each roll *produced*, not what's in anyone's hand. That also means a replay shows the board, rolls and payouts, not hands.

![Hex Ledger after rolling an 8: the producing hexes are highlighted and each player's payout is listed](docs/screenshot.png)

> Built with [Claude Code](https://claude.com/claude-code): the code was written by prompting, then checked by tests and by driving the app in a browser.

## Features

### Ledger and replay
- **Ledger tab, for everyone:** a plain-language record of the whole game, newest first: "Blue built a settlement on Ore 9 · Wheat 3 · Wood 3 (2:1 wheat harbor)", "Red built a road", "8 rolled: Red received +1 Wheat", "Orange took Largest army", plus map edits, harbors, robber moves and the game start. Filter by player or show only rolls.
- **Replay:** tap any entry to see the board and scoreboard exactly as they were at that moment, step back and forward, drag the slider, or press ▶ Play to watch the game unfold. Each device replays on its own, so it doesn't disturb the table.
- **Rewind (game master):** from a replayed point, **Rewind the game to here** makes it the live game again. The ledger records the rewind, and Undo brings everything back.
- Replay uses the copies the sync server keeps of every save. On the one-device version you still get the ledger, but not replay.

### Board setup
- **Room to work:** in Edit map the board takes most of the screen, with the editor beside it.
- **Set up, then Start game.** A new game opens in **Edit map**: lay out the terrain, numbers and harbors (or randomise them), then press **Start game**. Building and rolling unlock once the game starts.
- **Map stays editable until the first build.** After starting you can still edit or shuffle the map, right up until the first settlement, city or road goes down. Undo that build and the map opens up again. Games saved by older versions count as started, and locked if anything is built.
- **Two boards:** the standard 19-hex board for 2–4 players, and the 30-hex board for 5–6 players.
- **Starts blank.** You copy your real table into it, so any layout works.
- **Keyboard entry:** type a letter, press `Tab`, type the number, press `Enter`. Enter saves the hex and moves to the next one, row by row.
  - Letters: `W` wood (or `L`), `B` brick (or `C`), `S` sheep, `G` wheat (grain), `O` ore, `D` desert.
  - Three modes: **Letter + number**, **Letters only** or **Numbers only**. Lay out all the tiles first and do the number tokens in a second pass, just like at the table. Numbers-only mode skips deserts.
  - `Tab` skips a hex and `Shift+Tab` goes back. Typing you haven't saved can't be lost by accident: press `Enter` to save it or `Esc` to undo it.
  - Mistakes are caught (unknown letters, a 7 token, numbers outside 2–12).
- **Tap entry:** on a phone or tablet, tap a hex and pick its terrain and number from buttons.
- **Random map:** start a new game with a random board, or press **🎲 Randomise** in Edit map to deal **terrain**, **numbers**, **both** or **harbors** from the real set of tiles and tokens. **Keep 6 & 8 apart** (on by default) stops red numbers sitting next to each other. Each shuffle is one change, so Undo puts the old map back.
- **Tile counts:** counters show how many of each terrain and number a standard set has, so you notice when one is missing or doubled.

![Entering the map in letters-only mode](docs/map-entry.png)

### Board view
- **3D board:** switch **2D / 3D** on the board (per device). Thick tiles with little trees, wheat, rocks, sheep and dunes, raised number tokens, houses, cities, roads, the robber, harbors on the water and a wooden frame, with light and shadows. Drag to turn it, pinch or scroll to zoom, **Reset view** to start again. The game master can build, lay roads and move the robber by tapping in 3D, with the same rules as the flat board. Map editing uses the flat board. The 3D engine (three.js) only downloads when someone turns 3D on.
- **Tilt the board** (0–60°) so its angles match how the real board looks from your seat. A board seen across a table looks squashed front-to-back, so the straight-down drawing can seem too sharp-angled. Tokens and pieces stay round and readable. Per device, remembered, and double-click **Tilt** to reset.
- **Sea frame:** the island sits in a sea inside one big hexagon with a wooden rim, like the printed frame, and harbors float in the water. It turns with the board.
- **Rotate the board** to match your side of the table: ↺ / ↻ turn it 15° at a time, or type any angle in the degrees box and press `Enter` (`↑` / `↓` nudge it by 1°). The rotation is per device and never synced, so everyone can turn their own screen. Numbers and pieces stay upright.

### Building
- Tap a corner to place a **settlement**, tap it again to upgrade it to a **city**. Pieces take their player's colour.
- **Remove** mode turns a city back into a settlement, then removes the settlement. With roads on, it removes roads too.

### Roads and harbors (optional)
- **Turn each on or off.** New games tick both by default. The game master can show or hide either one at any time with the switches under the toolbar. Hiding keeps what was placed, so switching back on brings it all back.
- **Roads:** in **Roads** mode, pick a player and tap an edge. Tap a road again to take it away.
- **Longest road counted for you.** The scoreboard shows each player's longest unbroken road. Another player's settlement or city breaks a road, and a branch counts only its longest path.
- **Longest Road suggestion.** The game master's picker marks the player the board suggests: 5 or more in a row, and on a tie the current holder keeps it. The game master still gives the award.
- **Harbors are part of the map:** in **Edit map**, pick 3:1 or a 2:1 resource and tap one of the dots in the sea. Tap a harbor to remove it, or to swap it for the one picked. Counters show how many of each a printed board has.
- **Who can trade where.** The scoreboard and the Stats tab list the harbors each player's settlements and cities touch.
- **Distance rule enforced:** corners you can't build on are dimmed, and tapping one tells you why.
- **"Allow distance-rule breaks"** checkbox: if an illegal placement already happened at the table and nobody noticed, you can copy it in anyway. Pieces that break the rule get a dashed red ring.

### Rolling
- **Number pad from 2 to 12:** tap what was rolled.
- **Or just type it:** on a keyboard, start typing the number and an entry box pops up with a preview of who collects what. `Enter` pays out, `Esc` cancels. Anything outside 2–12 is refused.
- **Confirm before paying out** (on by default): tapping a number selects it, and **Confirm** or `Enter` pays it out. `Esc` cancels, so a mis-tap costs nothing. Switch it off to pay out on the first tap.
- **Payout card:** shows what each player collects. Settlements get 1, cities get 2.
- **Rolled number highlighted:** matching tokens turn gold and pulse, the hexes that pay glow, and the rest of the board fades back.
- **Robber:** a hex with the robber on it pays nothing, and the payout card shows who it blocked. On a 7 you're asked to move the robber.
- **Roll log:** what each roll paid out, plus a chart of how often each number has come up.

### Stats tab
- **Most rolled numbers:** a chart of how often each number has come up, with what fair dice would have produced so far, plus totals for rolls, the most rolled number and sevens.
- **Who gains on each roll:** a grid of what every player would collect on each number with the board as it stands (robber included). Each player's best number is outlined, there's a best number for the whole table, and an average number of cards per dice roll for each player. Hover over or tap a cell for the resource breakdown.

### Points
- **Sorted scoreboard everyone can see:** highest score first. Points: settlements 1, cities 2, plus 2 each for **largest army** and **longest road**. The game master assigns those with a tap, and a second tap takes the award away. Shows a progress bar to 10 and who's leading.
- Victory-point dev cards stay secret, as in the real game.

### Game master and players (with the sync server)
- **The game master runs the game.** They create it, enter the player names, lay out the map, place buildings, move the robber and confirm every roll. Nobody else can change anything; the server refuses edits without the game-master password.
- **Joining:** the game master's **Invite** shows a QR code and a link with the password built in. Scan it, pick your name, and you're in. You can also type the game code and password on the home screen.
- **Players** see the live board (and can rotate their own view), every payout, the scoreboard and the Stats tab. Their own row is marked **You**, their best numbers are ringed in gold on the board, and when one of them comes up the payout card says **⭐ Your best number!**
- **Two passwords per game:** a join password for players, and a game-master password that lets the GM take control from any device (a new phone, a cleared browser).
- **Anyone can start their own game** from the home screen and run it as game master. One server can host many games at once, each with its own code.
- **End game** (game master): after a confirmation that also records the winner (the points leader is suggested; pick someone else if victory-point cards decide it), play stops and everyone sees the final standings. The ledger records it, and Undo reopens the game.
- **New game** (game master) starts a fresh game under the same code and passwords, so everyone stays connected. The previous game stays one undo away.
- The game is stored in **PostgreSQL (in Docker)**, so it survives restarts. A badge shows **Live · N devices**, or **This device only** when there's no server (for example on GitHub Pages, where you're automatically in charge of a game on your own device).

### Housekeeping
- **Undo and redo** for the last 50 actions (`⌘Z` / `⇧⌘Z`, or Ctrl on Windows and Linux), seen on every device.
- **Auto-save:** the game is stored in your browser, so a refresh or a closed tab doesn't lose it.
- **Works on phones, tablets and laptops.**

### Deliberately left out
- **Hands and the bank.** Players keep their cards secret, so the app doesn't count them, and the bank is treated as unlimited.
- **Trading, dev cards, victory-point cards.** None of these change what a roll produces, and they're part of the in-person game.

## Run it locally

Requires Node 18+.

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

Needs Docker (Docker Desktop or OrbStack).

```bash
npm start            # Postgres in Docker + production build + server on port 5173
```

Open `http://<this computer's IP>:5173` (on macOS, `ipconfig getifaddr en0` prints the IP), tap **Start a new game**, and use **Invite** to get everyone else in.

- Postgres listens on `127.0.0.1:5434` only. Devices talk to the Node server, never to the database directly.
- Passwords are stored salted and hashed (scrypt), and repeated wrong guesses are slowed down. The connection is plain HTTP, so it's meant for your own Wi-Fi at the table, not the internet.
- The password in an invite link sits after `#`, so it's never sent to the server or written to its logs, and it's removed from the address bar once you've joined.
- Games saved before game masters existed show **Become the game master** the first time they're opened: set the two passwords and carry on with the same board.
- `docker compose down -v` deletes every game.

**Trying changes on other devices:** `npm run dev:lan` runs a dev server at `http://<this computer's IP>:5001` with live reload and its **own database** (`settlers_dev`), so it can run alongside the real game on 5173 without touching it. Pages on 5001 reload whenever the code changes. (Port 5000 is taken by macOS's AirPlay Receiver.)

**Developing:** `npm run dev:sync` runs a separate dev server on `http://localhost:5199` with live reload, backed by its own sync server on port 3099. It never touches the LAN port, so code changes don't reload anyone's game. (Earlier versions served the LAN game from the dev server, and every code change refreshed every player's page.)

## How it's built

Vanilla TypeScript and Vite, with the board drawn as SVG. There's no UI framework. The optional sync server is a single Node file (run as TypeScript directly by Node) with Postgres behind it.

```
src/
  board/       hex layouts and geometry (corner sharing and adjacency for the distance rule)
  engine/      pure game logic: production, actions, undo, keyboard entry
  ui/          board renderer and panels
  sync.ts      live sync for one game: join, receive updates (SSE), GM saves with version check
  net/api.ts   typed calls to the server
  identity.ts  per-game passwords and "who am I" on this device
  main.ts      app state and event handling
server/
  index.ts     sync server: many games in Postgres, join / GM passwords, pushes changes over SSE
  auth.ts      password hashing, game codes, brute-force limiter
docker-compose.yml   Postgres for the sync server
tests/         Vitest specs for the engine
```

Only the game master's device saves, and every save sends the version it was based on. If another game-master device saved first, the server refuses (HTTP 409) and the device switches to the newer game, so nothing is overwritten silently.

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
| [Catanatron](https://pypi.org/project/catanatron) | Python game engine with a strong AI player. A full game, not an in-person ledger. |
| [JSettlers2](https://github.com/jdmonin/JSettlers2) | Long-running Java client and server for playing online against people or AI. |

Contributions are welcome.

## Disclaimer

Hex Ledger is an unofficial fan project. It is not affiliated with, endorsed by, or sponsored by CATAN GmbH or CATAN Studio. CATAN is a trademark of CATAN GmbH. This project contains no official artwork or rules text. You need your own copy of the game to play.

## License

[MIT](LICENSE) © 2026 Martin Simango
