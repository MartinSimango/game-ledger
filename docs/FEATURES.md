# Features every game has

[Back to the main README](../README.md) · [Catan](games/catan/README.md) · [Scrabble](games/scrabble/README.md)

## Contents

- [Choosing a game](#choosing-a-game)
- [Ledger and replay](#ledger-and-replay)
- [Groups: past games, permanent players and stats](#groups-past-games-permanent-players-and-stats)
- [Game master and players (with the sync server)](#game-master-and-players-with-the-sync-server)
- [Housekeeping](#housekeeping)

## Choosing a game
- When the game master starts a new game they pick **which game** it is: **Catan** or **Scrabble**. The rest of the setup changes to fit: board and map options for Catan, just players for Scrabble. The name of the game being played is shown in the header and in the page title.
- Older saved games open as Catan games.
- Each game has its own page: [Catan](games/catan/README.md) and [Scrabble](games/scrabble/README.md). More games can be added later.

## Ledger and replay
- **Ledger tab, for everyone:** a plain-language record of the whole game, newest first, in each game's own words: "Red built a road" or "8 rolled: Red received +1 Wheat" in Catan, "Anna played QUIZ for 52 points" in Scrabble. Filter by player, or show only rolls (Catan) or plays (Scrabble).
- **Replay:** tap any entry to see the board and scoreboard exactly as they were at that moment, step back and forward, drag the slider, or press ▶ Play to watch the game unfold. Each device replays on its own, so it doesn't disturb the table.
- **Rewind (game master):** from a replayed point, **Rewind the game to here** makes it the live game again. The ledger records the rewind, and Undo brings everything back.
- Replay uses the copies the sync server keeps of every save. On the one-device version you still get the ledger, but not replay.

## Groups: past games, permanent players and stats
A **group** is a game master's circle of regulars, for example "Friday night". It keeps the history of your finished games and your permanent players. It's for the game master only.
- **The first screen offers three ways to start:** **Select a group**, **Create a group**, or **Play without a group**, with a short explanation of what a group is. Pick a group and you go straight to setting up the game, with that group chosen. A group is optional.
- **Back works everywhere:** the browser's Back and Forward buttons move between the start screen, setting up, the game and a group's page, and each screen has its own **← Back**. Going back from a game doesn't end it.
- **Create one** on the home screen (a name and a game-master password, or tick **No password**), or open one you run on another device with its code (and password, if it has one). Games in a group are run with the group's game-master password. On the one-device version groups are saved in the browser, with no password.
- **Past games:** every finished game, newest first, with the scores and a 👑 on the winner. Tap one to look back at it: the board as it ended, the whole ledger, and the **move-by-move replay**. You can't change a finished game, rewind it or reopen it.
- **Permanent players:** add the people you play with once (name and colour). When you start a game, pick them for each seat, or leave a seat as a **Guest** (and tap **☆ Save as permanent** if a guest turns out to be a regular). Retiring a player hides them from the picker but keeps their history.
- **Stats for each permanent player:**
  - everyone: games, wins and win rate, overall and for each game;
  - **Scrabble:** average score, best game, best play (and the word), bingos;
  - **Catan:** average points, how often they ended with Longest Road and Largest Army, cards collected from rolls per game;
  - **Head to head:** the higher score in a shared game wins, for every pair of permanent players.
- With a sync server a group lives on the server, so it follows you to any device. On the one-device version, history and players are kept in the browser (the last 15 finished games, with the ledger but without move-by-move replay).
- Finished games are final. The server refuses any change to one. Starting the next game in the same slot moves the finished game, with its replay history, into the group's history first.

## Game master and players (with the sync server)
- **The game master runs the game.** They create it, enter the player names and enter every move: builds and rolls in Catan, words in Scrabble. Nobody else can change anything; the server refuses edits without the game-master password.
- **Joining:** the game master's **Invite** shows a QR code and a link with the password built in. Scan it, pick your name, and you're in. You can also type the game code and password on the home screen.
- **Players** see the live board (and can turn or spin their own view), the scoreboard, the Stats tab and the ledger. Their own row is marked **You**. In Catan their best numbers are ringed in gold, and the payout card says **⭐ Your best number!** when one comes up.
- **Two passwords per game:** a join password for players, and a game-master password that lets the GM take control from any device (a new phone, a cleared browser).
- **Or no passwords at all.** When starting a game without a group, tick **No passwords** (a group can also be created with no password). Players then join with just the invite link or the game code, and the device that started the game is the game master. Any other device can press **Take control** on the "Who are you?" screen. The trade-off: **anyone who can reach the server and knows the game or group code can change it**, so use it at your own table on your own network, not on the open internet. Games in a group with a password always keep their passwords.
- **Anyone can start their own game** from the home screen and run it as game master. One server can host many games at once, each with its own code.
- **End game** (game master): after a confirmation that records the winner, play stops and everyone sees the final standings. The ledger records it. **A finished game is final:** there's no undo or reopening, which is why the confirmation matters. In Catan the points leader is suggested; in Scrabble the rack penalties are worked out first.
- **New game** (game master) starts a fresh game under the same code and passwords, so everyone stays connected. A game finished before that is kept in the group's history. One abandoned halfway stays one undo away.
- The game is stored in **a SQLite file on the host computer** (`~/.game-ledger/`, no Docker or database service), so it survives restarts. A badge shows **Live · N devices**, or **Saved in this browser** when there's no server (for example on GitHub Pages, where you're automatically in charge of a game on your own device).

## Housekeeping
- **Minimise a game instead of ending it.** **⌄ Minimise** in the header takes you back to the first screen while the game keeps going; a **Resume** card at the top brings you straight back to where you were. With a sync server you can have several games running and resume any of them from **Your games**. The one-device version holds one game at a time, and asks before replacing it.
- **Undo and redo** for the last 50 actions (until the game ends) (`⌘Z` / `⇧⌘Z`, or Ctrl on Windows and Linux), seen on every device.
- **Auto-save:** the game is stored in your browser, so a refresh or a closed tab doesn't lose it.
- **Works on phones, tablets and laptops.**
