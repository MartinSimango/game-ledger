# Roll Ledger

**An open-source, vibe-coded resource counter for CATAN-style board games.** MIT licensed.

You play on your real board with real dice. Roll Ledger is the bookkeeper next to it: copy your board in once, add settlements and cities as players build them, and tap the number each time someone rolls. It shows exactly what every player should collect.

For now it only counts resources. It doesn't play the game for you, and it isn't trying to.

![Roll Ledger after rolling an 8: the producing hexes are highlighted and each player's payout is listed](docs/screenshot.png)

> Built with [Claude Code](https://claude.com/claude-code): the code was written by prompting, then checked by tests and by driving the app in a browser.

## Features

### Board setup
- **Two boards:** the standard 19-hex board for 2–4 players, and the 30-hex board for 5–6 players.
- **Starts blank.** You copy your real table into it, so any layout works.
- **Keyboard entry:** type a letter, press `Tab`, type the number, press `Enter`. Enter saves the hex and moves to the next one, row by row.
  - Letters: `W` wood (or `L`), `B` brick (or `C`), `S` sheep, `G` wheat (grain), `O` ore, `D` desert.
  - Three modes: **Letter + number**, **Letters only** or **Numbers only**. Lay out all the tiles first and do the number tokens in a second pass, just like at the table. Numbers-only mode skips deserts.
  - Unsaved typing can't be lost by accident: `Tab` won't leave a hex until you press `Enter` (or `Esc` to undo your typing). `Shift+Tab` goes back one hex.
  - Mistakes are caught (unknown letters, a 7 token, numbers outside 2–12).
- **Tap entry:** on a phone or tablet, tap a hex and pick its terrain and number from buttons.
- **Tile counts:** counters show how many of each terrain and number a standard set has, so you notice when one is missing or doubled.

![Entering the map in letters-only mode](docs/map-entry.png)

### Building
- Tap a corner to place a **settlement**, tap it again to upgrade it to a **city**. Pieces take their player's colour.
- **Remove** mode turns a city back into a settlement, then removes the settlement.
- **Distance rule enforced:** corners you can't build on are dimmed, and tapping one tells you why.
- **"Allow distance-rule breaks"** checkbox: if an illegal placement already happened at the table and nobody noticed, you can copy it in anyway. Pieces that break the rule get a dashed red ring.

### Rolling
- **Number pad from 2 to 12:** tap what was rolled.
- **Payout card:** shows each player's cards for that roll. Settlements get 1, cities get 2.
- **Rolled number highlighted:** matching tokens turn gold and pulse, the hexes that pay glow, and the rest of the board fades back.
- **Robber:** a hex with the robber on it pays nothing, and the payout card shows who it blocked. On a 7 you're asked to move the robber.
- **Bank shortage rule:** if the bank can't pay everyone owed a resource, nobody gets it. If only one player is owed it, they get whatever is left. The payout card says when this happens.

### Hands and bank
- **Running hand totals** for every player, with `−` / `+` buttons for discards, steals, trades and port swaps. Every card moves between a hand and the bank, so the totals always add up.
- **Spend buttons** for road, settlement, city and dev card take the cost from the player's hand and return it to the bank. They're greyed out when the player can't afford it.
- **Bank tracker** (19 of each resource, or 24 on the 5–6 player board) that warns when a resource is running low.

### Housekeeping
- **Roll log** with a chart of how often each number has come up.
- **Undo** for your last 50 actions.
- **Auto-save:** the game is stored in your browser, so a refresh or a closed tab doesn't lose it.
- **Works on phones, tablets and laptops.** No account, no server, nothing to install.

## Getting started

Requires Node 18+.

```bash
git clone https://github.com/MartinSimango/roll-ledger.git
cd roll-ledger
npm install
npm run dev          # http://localhost:5173
```

To use it on your phone at the table, run `npm run dev -- --host` and open the address it prints from a phone on the same Wi-Fi.

```bash
npm test             # unit tests (Vitest)
npm run build        # type-check + production build into dist/
```

`dist/` is a static site, so you can host it anywhere (GitHub Pages, Netlify, or just open it locally).

## How it's built

Vanilla TypeScript and Vite, with the board drawn as SVG. There's no UI framework.

```
src/
  board/       hex layouts and geometry (corner sharing and adjacency for the distance rule)
  engine/      pure game logic: production, bank shortage rule, actions, undo, keyboard entry
  ui/          board renderer and panels
  main.ts      app state and event handling
tests/         Vitest specs for the engine
```

The game logic in `src/engine/` doesn't touch the DOM. Every action takes a state and returns a new one, which makes undo and testing straightforward.

## Possible next steps

- Roads on the board (for longest road)
- Victory point tracking
- Harbours and trade ratios
- Seafarers / Cities & Knights expansions

Contributions are welcome.

## Disclaimer

Roll Ledger is an unofficial fan project. It is not affiliated with, endorsed by, or sponsored by CATAN GmbH or CATAN Studio. CATAN is a trademark of CATAN GmbH. This project contains no official artwork or rules text. You need your own copy of the game to play.

## License

[MIT](LICENSE) © 2026 Martin Simango
