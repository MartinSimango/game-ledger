# The desktop app

[Back to the main README](../README.md)

Game Ledger for Mac, Windows and Linux. Open it, start a game, press **Invite**, and everyone at the table follows on their own phone by scanning the QR code. The computer and the phones need to be on the same Wi-Fi. Only the computer needs the app; phones just use their browser.

## Install

Download the file for your computer from the [latest release](https://github.com/MartinSimango/game-ledger/releases/latest).

| Computer | File |
|---|---|
| Mac (Intel or Apple silicon) | `.dmg` |
| Windows (64-bit) | `.exe` |
| Linux (64-bit Intel or AMD) | `.AppImage`, or `.deb` for Debian and Ubuntu |

The app isn't signed with a paid certificate, so your computer warns you the first time. Only continue if you downloaded it from the link above. `SHA256SUMS.txt` on the release lets you check the file.

- **Mac:** drag the app to Applications and open it. When macOS refuses, go to **System Settings → Privacy & Security**, scroll down and press **Open Anyway**.
- **Windows:** when SmartScreen appears, choose **More info → Run anyway**.
- **Linux:** make the AppImage executable (`chmod +x`), then run it.

If the computer asks whether Game Ledger may **accept incoming connections**, or use **private networks**, allow it. Phones can't connect otherwise.

## Good to know

- **Phones are connected while the app is open.** Quitting it, or letting the computer sleep, disconnects them. The game is saved, and they reconnect by themselves once the app is open again.
- **The app doesn’t update itself.** Install a newer version over the old one; your games stay.
- **To join a game that's running on another computer,** open its invite link in a browser.
- It always uses port **5180**. If another program has it, the app says so and closes. Set `GAME_LEDGER_PORT` to use another; phones and this computer then need the game's passwords again.

## Where games are saved

In a SQLite file called `game-ledger.db`, in the folder `io.github.martinsimango.game-ledger/games` inside:

| Computer | Folder |
|---|---|
| Mac | `~/Library/Application Support` |
| Windows | `%LOCALAPPDATA%` |
| Linux | `~/.local/share` |

This is separate from the games of a server started with `npm start` (`~/.game-ledger`). To bring those into the app, quit both, move everything out of the app's `games` folder, then copy everything in `~/.game-ledger` into it. The copied games **take the place** of any already in the app; don't mix files from the two. Afterwards, join your game with its code and enter the game-master password to take control again.

## Build it yourself

You need Node, [Rust](https://rustup.rs) and [Tauri's system packages](https://v2.tauri.app/start/prerequisites/).

```bash
npm ci
npm run desktop:dev      # run it
npm run desktop:build    # make an installer for the system you're on
```

To try it without touching your own games, set `GAME_LEDGER_DATA_DIR` to another folder and `GAME_LEDGER_PORT` to another port.

**How it works:** the app (`src-tauri`) runs the same Rust server as `npm start` (`crates/server`) and shows it in a window, so the computer sees exactly what the phones see. The page has no access to the computer beyond what any web page has.
