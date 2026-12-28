# Game Ledger features

The full list of what Game Ledger does. [Back to the README](../README.md).

## Contents

- [Choosing a game](#choosing-a-game)
- [Scrabble](#scrabble)
- [Ledger and replay](#ledger-and-replay)
- [Board setup](#board-setup)
- [Board view](#board-view)
- [Building](#building)
- [Roads and harbors (optional)](#roads-and-harbors-optional)
- [Rolling](#rolling)
- [Stats tab](#stats-tab)
- [Points](#points)
- [Game master and players (with the sync server)](#game-master-and-players-with-the-sync-server)
- [Housekeeping](#housekeeping)
- [Deliberately left out](#deliberately-left-out)

## Choosing a game
- When the game master starts a new game they pick **which game** it is: **Catan** (hex-tile settling, with a board, dice, roads and harbors) or **Scrabble**. The rest of the setup changes to fit: board and map options for Catan, just players for Scrabble. The name of the game being played is shown in the header and in the page title.
- Everything below under *Ledger and replay*, *Game master and players* and *Housekeeping* works the same in both games: the ledger, replay, undo, invite links, live sync, End game.
- Older saved games open as Catan games.

## Scrabble
Play on your real board with your own tiles. The game master (or whoever keeps score) enters each move, and Game Ledger works out the points.
- **Board:** the standard 15×15 board with double and triple letter and word squares and the centre star.
- **Enter a word:** tap the square where it starts, tap it again (or press **Across / Down**) to turn it, and type only the **new tiles** you placed. Tiles already on the board are stepped over for you. Type `?` before a letter for a **blank**.
- **Scored for you:** you see the words you made, including cross-words, and the total as you type. Premium squares count only for newly placed tiles, word multipliers stack, blanks score nothing, and using all seven tiles adds the **50-point bingo**. If your house rules differ, type the score yourself.
- **No dictionary on purpose.** The players are the judges. If a word is challenged off, **Word rejected** takes it off the board and removes its score, and the turn is lost. **Challenge failed** makes the challenger skip a turn.
- **Swap a blank (house rule):** press **🔁 Swap a blank**, tap a blank on the board, and it becomes the real letter tile (scoring that letter's value from then on), either together with a word or as a turn of its own (**Swap only**). The blank goes back to the player's rack. A rejected word takes its swap back too.
- **Turn the board to face you:** the flat board turns in 90° steps (↺ ↻) or to any angle you type, on your device only, just like turning the real board around the table.
- **3D board:** switch to **3D** to spin, tilt and zoom a wooden board with raised tiles. Tapping a square works in 3D too, and everyone (players included) can look around on their own device.
- **Pass, exchange, undo:** turns rotate automatically, and you can enter a move for any player. Undo and redo take back anything.
- **Scores and stats:** a sorted scoreboard showing whose turn it is, plus a Stats tab with each player's words, average, best play and bingos, and a count of tiles not yet on the board.
- **Ending:** **End game** asks for the tiles left on each rack and who went out, takes those points off, gives them to the player who went out, and records the winner.
- **Ledger and replay:** "Anna played QUIZ for 52 (QUIZ 52, +50 for using all seven tiles)", passes, challenges and the final adjustments are all written down, and you can replay the board move by move.
- Racks and the bag stay secret, like everyone's cards in Catan.

## Ledger and replay
- **Ledger tab, for everyone:** a plain-language record of the whole game, newest first: "Blue built a settlement on Ore 9 · Wheat 3 · Wood 3 (2:1 wheat harbor)", "Red built a road", "8 rolled: Red received +1 Wheat", "Orange took Largest army", plus map edits, harbors, robber moves and the game start. Filter by player or show only rolls.
- **Replay:** tap any entry to see the board and scoreboard exactly as they were at that moment, step back and forward, drag the slider, or press ▶ Play to watch the game unfold. Each device replays on its own, so it doesn't disturb the table.
- **Rewind (game master):** from a replayed point, **Rewind the game to here** makes it the live game again. The ledger records the rewind, and Undo brings everything back.
- Replay uses the copies the sync server keeps of every save. On the one-device version you still get the ledger, but not replay.

## Board setup
*The sections from here to Points are about the Catan game.*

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
- Tap a corner to place a **settlement**, tap it again to upgrade it to a **city**. Pieces take their player's colour.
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
- **Rolled number highlighted:** matching tokens turn gold and pulse, the hexes that pay glow, and the rest of the board fades back.
- **Robber:** a hex with the robber on it pays nothing, and the payout card shows who it blocked. On a 7 you're asked to move the robber.
- **Roll log:** what each roll paid out, plus a chart of how often each number has come up.

## Stats tab
- **Most rolled numbers:** a chart of how often each number has come up, with what fair dice would have produced so far, plus totals for rolls, the most rolled number and sevens.
- **Who gains on each roll:** a grid of what every player would collect on each number with the board as it stands (robber included). Each player's best number is outlined, there's a best number for the whole table, and an average number of cards per dice roll for each player. Hover over or tap a cell for the resource breakdown.

## Points
- **Sorted scoreboard everyone can see:** highest score first. Points: settlements 1, cities 2, plus 2 each for **largest army** and **longest road**. The game master assigns those with a tap, and a second tap takes the award away. Shows a progress bar to 10 and who's leading.
- Victory-point dev cards stay secret, as in the real game.

## Game master and players (with the sync server)
- **The game master runs the game.** They create it, enter the player names, lay out the map, place buildings, move the robber and confirm every roll. Nobody else can change anything; the server refuses edits without the game-master password.
- **Joining:** the game master's **Invite** shows a QR code and a link with the password built in. Scan it, pick your name, and you're in. You can also type the game code and password on the home screen.
- **Players** see the live board (and can rotate their own view), every payout, the scoreboard and the Stats tab. Their own row is marked **You**, their best numbers are ringed in gold on the board, and when one of them comes up the payout card says **⭐ Your best number!**
- **Two passwords per game:** a join password for players, and a game-master password that lets the GM take control from any device (a new phone, a cleared browser).
- **Anyone can start their own game** from the home screen and run it as game master. One server can host many games at once, each with its own code.
- **End game** (game master): after a confirmation that also records the winner (the points leader is suggested; pick someone else if victory-point cards decide it), play stops and everyone sees the final standings. The ledger records it, and Undo reopens the game.
- **New game** (game master) starts a fresh game under the same code and passwords, so everyone stays connected. The previous game stays one undo away.
- The game is stored in **a SQLite file on the host computer** (`~/.game-ledger/`, no Docker or database service), so it survives restarts. A badge shows **Live · N devices**, or **This device only** when there's no server (for example on GitHub Pages, where you're automatically in charge of a game on your own device).

## Housekeeping
- **Undo and redo** for the last 50 actions (`⌘Z` / `⇧⌘Z`, or Ctrl on Windows and Linux), seen on every device.
- **Auto-save:** the game is stored in your browser, so a refresh or a closed tab doesn't lose it.
- **Works on phones, tablets and laptops.**

## Deliberately left out
- **Hands and the bank.** Players keep their cards secret, so the app doesn't count them, and the bank is treated as unlimited.
- **Trading, dev cards, victory-point cards.** None of these change what a roll produces, and they're part of the in-person game.
