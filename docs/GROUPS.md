# Groups

[Back to the main README](../README.md) · [Features every game has](FEATURES.md) · [Catan](games/catan/README.md) · [Scrabble](games/scrabble/README.md)

A **group** is the people you play with regularly: your family, your Friday night friends, a club. Game Ledger remembers a group's **players** and **every game you finish together**, so you can look back at old games, replay them, and see who wins most.

Groups are optional. For a one-off game, choose **No-group game** on the start screen and nothing is kept once the game is over.

## Contents

- [Where groups are kept](#where-groups-are-kept)
- [Creating a group](#creating-a-group)
- [Starting a game in a group](#starting-a-game-in-a-group)
- [Permanent players](#permanent-players)
- [Past games](#past-games)
- [Stats](#stats)
- [Using a group on another device](#using-a-group-on-another-device)
- [Passwords](#passwords)
- [What groups can't do (yet)](#what-groups-cant-do-yet)
- [For developers: how it works](#for-developers-how-it-works)

## Where groups are kept

| | With a sync server (playing together on your network) | One-device version (GitHub Pages, or no server) |
|---|---|---|
| Kept | On the server, in its SQLite file | In this browser, on this device |
| Open it from another phone | Yes, with the group code | No |
| Password | Optional | None |
| Finished games kept | All of them | The last 15 per group |
| Move-by-move replay of past games | Yes | No (the ledger is kept, the board at each step isn't) |

Clearing the browser's site data deletes groups kept in the browser.

## Creating a group

1. On the start screen, tap **Group game**.
2. Under **Create a group**, type a name (for example "Friday night" or "The Smiths").
3. With a sync server, choose a **game-master password**, or tick **No password** (see [Passwords](#passwords)).
4. Tap **Create group**. Its page opens, ready for you to add players.

Your groups are listed under **Your groups** on the Group game page from then on.

## Starting a game in a group

- On the start screen tap **Group game**, then **Start a game →** next to the group. You go straight to setting up the game (Catan or Scrabble) with the group already chosen.
- Or, on the group's own page, tap **New game**.
- On the setup screen, each seat has a picker: choose one of the group's **permanent players**, or leave it as **Guest** and type a name.
- When the next game starts in the same place (**New game** at the end of a game), the same group and the same players are filled in for you.

The game's header shows the group next to the game, for example **SCRABBLE · THE SMITHS**, on every device. The Resume card and the Previous games list show it too.

## Permanent players

Open the group's page (**Players & past games**) and choose the **Players** tab.

- **Add** someone once, with a name and a favourite colour (Red, Blue, White, Orange, Green or Brown). Names must be different from each other. When you start a game they get that colour if no other permanent player has taken it, and you can change it for that game.
- **Rename** or **recolour** them at any time with **Save**. Their past games and stats stay with them.
- **Retire** someone who no longer plays. They disappear from the seat picker, but their past games and stats are kept, under **Retired players**. **Bring back** undoes it.
- **Guests:** while setting up a game, a seat left as Guest shows **☆ Save as permanent** once it has a name. Tap it to add that person to the group and seat them as themselves.

Stats only count seats taken by permanent players. A guest's scores still appear in that game's results.

## Past games

The group's page opens on **Past games**: every game played in the group, newest first, with each player's score and a 👑 on the winner. A game still being played shows as **In progress**. Tap it to carry on.

Tap a finished game to look back at it:

- the board as it ended, the scores and the winner;
- the whole **Ledger**: every roll, build, word, pass and challenge;
- the **move-by-move replay** (with a sync server): step through the game or press ▶ Play.

**Finished games are final.** Nobody can undo, redo, rewind or reopen a finished game, and the server refuses any change to one. That's why ending a game asks you to confirm first. When the game master starts the next game in the same place, the finished one moves, with its whole replay, into the group's history, and everyone at the table stays connected for the new game.

## Stats

On the group's page, choose the **Stats** tab. Tap a player's name in the leaderboard to see their details.

| Stat | What it means |
|---|---|
| Games, Wins, Win rate | Finished games they sat in, and how many they won, overall and per game |
| Catan *wins/games*, *avg* | Wins out of Catan games played, and their average final points |
| Scrabble *wins/games*, *avg* | Wins out of Scrabble games played, and their average final score |
| **Scrabble:** Average score, Best game | Final scores (after the end-of-game rack penalties) |
| **Scrabble:** Best play | Their highest-scoring single turn, and its word |
| **Scrabble:** Bingos | Turns where they used all seven tiles (the 50-point bonus) |
| **Catan:** Average points | Visible victory points at the end (settlements, cities, Longest Road, Largest Army) |
| **Catan:** Longest road / Largest army | How many games they finished holding it |
| **Catan:** Cards from rolls | Resource cards collected from dice rolls, per game |
| **Head to head** | For every pair of permanent players who have played together: whoever finished with the higher score in a shared game wins that one. Equal scores count as ties |

Only finished games count, and only for permanent players. The winner of a game is the one recorded when it ended: chosen by the game master in Catan (victory-point cards are secret, so the points leader is only a suggestion), and the highest score in Scrabble.

## Using a group on another device

*With a sync server only.*

The group's page shows its **group code** (six letters and numbers). On the other phone or computer:

1. Tap **Group game**.
2. Open **Open a group you run on another device**.
3. Enter the code, and the group's game-master password (leave it empty if the group has none).

That device then lists the group under **Your groups** too. A group with no password also opens from a link with its code, for example `…/?group=abc123`.

## Passwords

*With a sync server only. On the one-device version nothing has a password.*

- **A group with a password:** only someone with that password can see or change the group, its players and its history. Games started in the group are run with the group's game-master password, and players still join each game with that game's own join password (it's in the invite link and QR code).
- **A group with no password:** anyone who can reach the server and knows the group code can see and change it. Games started in it have no passwords either: players join with the invite link or game code, and the device that started the game is the game master (another device can press **Take control**). This is meant for your own table on your own network.

You can't add or remove a group's password later.

## What groups can't do (yet)

- Rename or delete a group (players can be renamed and retired).
- Add or remove a group's password after creating it.
- Move a game into a group after it has started, or out of one.
- Count games that ended before groups existed: they have no saved results, so they don't appear in a group's history or stats.
- Share a one-device group between devices: it lives in that browser only.

## For developers: how it works

- **Results, worked out once:** when the game master ends a game, the app works out a short **summary** (game, winner, and for each player: score, permanent player id, and game-specific numbers like bingos or cards) and saves it inside the game's `ended` record (`src/groups/summary.ts`). Stats are computed from these summaries only (`src/groups/stats.ts`), so they never need whole games.
- **On the server** (`crates/server/src/db.rs`): tables `groups` (id, name, game-master hash) and `group_members` (permanent players, archived rather than deleted). The `games` table gained `group_id`, `summary`, `ended_at` and `archived`. Columns are added to existing databases automatically. A game in a group uses the group's game-master hash. "No password" is stored as a marker in place of a hash.
- **Finished means final:** a save to a game with `ended_at` set is refused, unless it is a different game (new `gameId`) taking its slot. In that case the finished game, with its replay history, is first copied to a new archived record.
- **API** (`crates/server/src/routes.rs`): `POST /api/groups`, `GET /api/groups/:id`, `POST /api/groups/:id/auth`, `GET /api/groups/:id/overview` (members and games, game master only), `POST /api/groups/:id/members`, `PATCH /api/groups/:id/members/:memberId`.
- **One-device version** (`src/groups/local.ts`): groups, players and up to 15 finished games per group in `localStorage`. The single group of earlier versions shows up as "My group".
- Tests: `tests/groups.test.ts` (summaries and stats), `tests/localgroup.test.ts` (browser groups), `tests/db.test.ts` (server storage, archiving, upgrades).
