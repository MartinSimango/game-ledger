# Catan in Game Ledger

[Back to the main README](../../../README.md) · [Features every game has](../../FEATURES.md) · [Scrabble](../scrabble/README.md)

Game Ledger sits beside your real Catan board, with your own dice and cards, and writes the game down: every roll and who received what, every settlement, city, road and harbor, every robber move and award. Nobody has to rely on memory, and no resource card gets missed or miscounted.

![Catan in 2D: roads, harbors, settlements and cities, with the hexes that paid out on a roll of 10 highlighted](board-2d.png)

![Catan in 3D, which you can spin and zoom](board-3d.png)

## Contents

- [The ledger](#the-ledger)
- [Board setup](#board-setup)
- [Board view](#board-view)
- [Building](#building)
- [Roads and harbors (optional)](#roads-and-harbors-optional)
- [Rolling](#rolling)
- [Stats tab](#stats-tab)
- [Points](#points)
- [Ending the game](#ending-the-game)
- [Deliberately left out](#deliberately-left-out)

## The ledger
- Everything is written in plain language, newest first: "Blue built a settlement on Ore 9 · Wheat 3 · Wood 3 (2:1 wheat harbor)", "Red built a road", "8 rolled: Red received +1 Wheat", "Orange took Largest army", plus map edits, harbors, robber moves and "Catan game started".
- Filter by player or show only rolls. Replay and rewind work as described in [the shared features](../../FEATURES.md#ledger-and-replay): tap an entry to see the board and scoreboard exactly as they were.

## Board setup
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

![Entering the map in letters-only mode](map-entry.png)

## Board view
- **3D board:** switch **2D / 3D** on the board (per device). Thick tiles with little trees, wheat, rocks, sheep and dunes, raised number tokens, houses, cities, roads, the robber, harbors on the water and a wooden frame, with light and shadows. Drag to turn it, pinch or scroll to zoom, **Reset view** to start again. The game master can build, lay roads and move the robber by tapping in 3D, with the same rules as the flat board. Map editing uses the flat board. The 3D engine (three.js) only downloads when someone turns 3D on.
- **Tilt the board** (0–60°) so its angles match how the real board looks from your seat. A board seen across a table looks squashed front-to-back, so the straight-down drawing can seem too sharp-angled. Tokens and pieces stay round and readable. Per device, remembered, and double-click **Tilt** to reset.
- **Sea frame:** the island sits in a sea inside one big hexagon with a wooden rim, like the printed frame, and harbors float in the water. It turns with the board.
- **Rotate the board** to match your side of the table: ↺ / ↻ turn it 15° at a time, or type any angle in the degrees box and press `Enter` (`↑` / `↓` nudge it by 1°). The rotation is per device and never synced, so everyone can turn their own screen. Numbers and pieces stay upright.

## Building
- Tap a corner to place a **settlement**, tap it again to upgrade it to a **city**, and once more to remove it. Pieces take their player's colour.
- **Colours** are a fixed set: Red, Blue, White, Orange, Green and Brown. Each player picks one on the new game screen, and picking a colour someone else has swaps the two.
- **Remove** mode turns a city back into a settlement, then removes the settlement. With roads on, it removes roads too.

## Roads and harbors (optional)
- **Turn each on or off.** New games tick both by default. The game master can show or hide either one at any time with the switches under the toolbar. Hiding keeps what was placed, so switching back on brings it all back.
- **Roads:** in **Roads** mode, pick a player and tap an edge. Tap a road again to take it away.
- **Longest road counted for you.** The scoreboard shows each player's longest unbroken road. Another player's settlement or city breaks a road, and a branch counts only its longest path.
- **Longest Road suggestion.** The game master's picker marks the player the board suggests: 5 or more in a row, and on a tie the current holder keeps it. The game master still gives the award.
- **Harbors are part of the map:** in **Edit map**, pick 3:1 or a 2:1 resource and tap one of the dots in the sea. Tap a harbor to remove it, or to swap it for the one picked. Counters show how many of each a printed board has.
- **Who can trade where.** The scoreboard and the Stats tab list the harbors each player's settlements and cities touch.
- **Distance rule enforced:** corners you can't build on are dimmed, and tapping one tells you why.
- **"Allow distance-rule breaks"** checkbox: if an illegal placement already happened at the table and nobody noticed, you can copy it in anyway. Pieces that break the rule get a dashed red ring.

## Rolling
- **Number pad from 2 to 12:** tap what was rolled.
- **Or just type it:** on a keyboard, start typing the number and an entry box pops up with a preview of who collects what. `Enter` pays out, `Esc` cancels. Anything outside 2–12 is refused.
- **Confirm before paying out** (on by default): tapping a number selects it, and **Confirm** or `Enter` pays it out. `Esc` cancels, so a mis-tap costs nothing. Switch it off to pay out on the first tap.
- **Payout card:** shows what each player collects. Settlements get 1, cities get 2.
- **Rolled number highlighted:** matching tokens turn gold and pulse, the hexes that pay and the settlements and cities collecting from them light up, and the rest of the board fades back.
- **Robber:** a hex with the robber on it pays nothing, and the payout card shows who it blocked. On a 7 you're asked to move the robber.
- **Roll log:** what each roll paid out, plus a chart of how often each number has come up.

## Stats tab
- **Most rolled numbers:** a chart of how often each number has come up, with what fair dice would have produced so far, plus totals for rolls, the most rolled number and sevens.
- **Who gains on each roll:** a grid of what every player would collect on each number with the board as it stands (robber included). Each player's best number is outlined, there's a best number for the whole table, and an average number of cards per dice roll for each player. Hover over or tap a cell for the resource breakdown.

## Points
- **Sorted scoreboard everyone can see:** highest score first. Points: settlements 1, cities 2, plus 2 each for **largest army** and **longest road**. The game master assigns those with a tap, and a second tap takes the award away. Shows a progress bar to 10 and who's leading.
- Victory-point dev cards stay secret, as in the real game.

## Ending the game
- **End game** (game master) asks for a confirmation that also records the winner. The points leader is suggested; pick someone else if victory-point cards decide it. Play stops and everyone sees the final standings. A finished game is final (no undo or reopening), and it is kept in [your group's history](../../FEATURES.md#groups-past-games-permanent-players-and-stats) with its stats.

## Deliberately left out
- **Hands and the bank.** Players keep their cards secret, so the app doesn't count them, and the bank is treated as unlimited.
- **Trading, dev cards, victory-point cards.** None of these change what a roll produces, and they're part of the in-person game.
