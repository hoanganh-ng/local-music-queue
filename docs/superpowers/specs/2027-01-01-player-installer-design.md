# Player installer and updates: Design

**Date:** 2027-01-01
**Status:** Waiting for the Product Owner's approval

Build step 5 of the [room design](2026-12-28-shared-speaker-room-design.md#11-build-order). That design stays the only source of product behaviour; section 11 lists what changes in it. Items marked **(call)** were chosen by the designer and may be changed at review.

## 1. Intent

Today the player runs only from the project folder, started by hand in a terminal. It stops for good when Brave crashes, and it never renews `yt-dlp`, so search breaks some day. The office needs a speaker that someone sets up once and then forgets.

The first machine is the Product Owner's own laptop, because it already has all the player needs. A machine used only for music comes later, with the same installer.

**Done when**, on that laptop:

- one pasted line installs the player, and it keeps the pairing it has now;
- the laptop restarts, and music plays in an open room with nobody touching a terminal;
- Brave is killed in the middle of a song, and the same song goes on by itself;
- `mueue update` brings in a newer release, and a broken release puts the old one back.

## 2. Goals, non-goals, anti-goals

**Goals:** install with one line; start with the machine; recover alone; update with one command; choose the sound output; remove cleanly; tell the owner when the player is too old.

**Not now:**

- 32-bit machines, such as the Orange Pi PC Plus, and Android. Neither Brave nor Node.js 24 is published for 32-bit ARM. Android would need a player of its own.
- Updates that install themselves. Music should not stop because of an update nobody asked for.
- Distribution packages, a window or tray icon, Windows and macOS.
- Replacing or unpairing a player. That is the next group, "owner and invite".

**It has failed, even if it works, if** installing needs knowledge of Node.js or Git, if an update can leave the office without music, or if the player ever touches the owner's own Brave profile.

## 3. Approaches considered

| Approach | Trade-off |
|---|---|
| **A. One command into the user's own folder (chosen)** | No administrator for the player, same on every 64-bit Linux with systemd, easy to go back a version. The owner pastes one line into a terminal. |
| B. Debian package from our own repository | Updates with the system. Needs an administrator, a signing key and a package repository to look after, and covers Ubuntu and Debian only. |
| C. Container | Everything in one box. Docker must be installed first, and sound and a real browser window are awkward inside. |

The Product Owner chose A on 2027-01-01.

**Recovery** had two ways: the player restarts Brave itself, or the whole player ends and the system starts it again. The second is chosen **(call)**: it covers a crash of either one with a single mechanism, and the room already resumes a song at its last known position when a player returns.

## 4. What the owner sees

**Install.** The Home page's "Connect your speaker" shows the line to copy **(call)**:

```
curl -fsSL https://music-queue.somestuffs.workers.dev/install.sh | bash
```

It checks the machine, downloads, starts the player and ends with the pairing code and the address to enter it at. A player that is already paired says so instead. If something is missing it changes nothing and says what to install, with the exact command: Brave, `xvfb`, or a 64-bit machine with systemd.

It never asks for a password **(call)**. Installing Brave and `xvfb` stays the owner's own step, because it changes the whole machine.

**The command `mueue`** **(call, names included)**

| Command | Does |
|---|---|
| `mueue` or `mueue status` | Running or not, connected or not, paired or the pairing code, version, sound output, newest release |
| `mueue update` | Updates, or says it is already the newest |
| `mueue sound` | Lists the outputs and asks which one; "same as the computer" is the first choice and the default |
| `mueue stop`, `mueue start` | Off until started again, also after a restart of the machine; on |
| `mueue log` | What the player said lately |
| `mueue uninstall` | Removes everything except the pairing, and says where that is |

Uninstalling keeps the pairing **(call)**, because a person cannot yet pair a second player over an old one: without it, a new installation could not be paired at all. `mueue uninstall --pairing` removes it too, after a warning.

**A player that is too old.** The owner's Home page and room page say "Update your player", with the command to run, in place of "speaker offline". Guests go on seeing "speaker offline".

## 5. What is installed

Everything is in the user's own home folder.

| What | Where |
|---|---|
| Each version: our program in one file, the sound page, its own Node.js 24 | `~/.local/share/local-music-queue/versions/<version>/` |
| Which version is in use | a link, `current`, beside them |
| Pairing secret, `yt-dlp`, settings, Brave's profile | where they are today |
| The command | `~/.local/bin/mueue` |
| The background service | a systemd user service named `mueue` |

- The folder keeps today's name, so the pairing on the Product Owner's laptop carries over.
- Node.js comes inside the download, unchanged from nodejs.org and checked against its published checksum when we build. Nothing on the owner's machine has to match.
- The newest version and the one before are kept; older ones are deleted after a successful update.
- If `~/.local/bin` is not in the user's path, the installer prints the full path to type instead.

**Developing on the same laptop.** A player started from the project folder uses a folder and a Brave profile of its own **(call)**, and therefore needs a pairing of its own. Otherwise it would push the installed one out.

## 6. Running

- The service starts with the machine, also before anyone signs in. Where the system refuses that, the installer says which command allows it, and the player starts at sign-in until then.
- After a crash of the player or of Brave it starts again in about 5 seconds, then more slowly if it keeps failing, up to once a minute **(call)**. It never gives up by itself on something that may pass, such as no internet.
- It stays stopped, and `mueue status` says why, when starting again cannot help: Brave or `xvfb` is missing, the player is too old, or another copy has taken over.
- An in-room song must answer within the 60 seconds of the room design, including the restart.
- The log is the system's own journal. It never holds the secret. A pairing code may appear, as the room design allows.
- A laptop that sleeps or has its lid closed plays nothing. On waking, the player connects again.

**Sound output.** The choice is kept by the output's lasting name and given to Brave alone, so the owner's calls and notifications stay where they were. Changing it restarts Brave; the song goes on. If the chosen output is missing, sound comes from the computer's own choice and `mueue status` says so **(call)**.

## 7. Updating

1. Look up the newest release. If it is the installed one, say so and stop.
2. Download it beside the current version and check its checksum. Nothing has changed yet.
3. Move the link, and restart the service. The music pauses for some seconds and the song goes on.
4. Wait up to 60 seconds for the new version to say that it reached the cloud and that its page in Brave is open.
5. If it does not, move the link back, restart, and say that the old version is running again and where to read why.

Two updates at once must not mix; the second one says that an update is running. An update cut off at any point leaves a working player. Installing again with the pasted line does the same as an update.

**`yt-dlp`** is renewed once a day and after a failed search or mix, then that search is tried once more, as the room design says. A new copy replaces the old one only after its checksum matches and it runs. A failed renewal keeps the old copy and is not repeated more than once an hour **(call)**.

## 8. Publishing a release

- One command in the project, `pnpm release:player`, runs `pnpm check`, builds the two downloads (x64 and arm64) with their checksums, and creates the release on GitHub. Only the Product Owner decides when, as with deploying.
- Releases are named `player-v0.1.0` and count up. They appear on the public releases page and become its "Latest", in place of the old application's `v1.1.01` **(call)**.
- The pasted line's script is served by our own site, as a plain file. It downloads from GitHub, which costs us nothing.
- The cloud states which message versions it accepts. Today that is exactly one, so a newer player would be turned away as well. It must accept the version before too, for as long as we choose **(call)**. Order of a change: deploy the cloud that accepts both, release the player, and only later drop the old version.
- arm64 is built, and called untested until it has run on a real arm64 machine.

## 9. Security

- Downloads use HTTPS only and are checked against the checksum published with the release. This catches a damaged download, not a stolen GitHub account; signing is left out for now **(call)**.
- The script does nothing until it has arrived whole, so a cut connection cannot run half of it.
- No text from outside becomes part of a shell command. Version names are checked against a strict shape before they are used in a path.
- The folder and the secret stay readable only by their user. The installer and `mueue` refuse to run as root.
- The note that a player is too old is taken only from a player that proves who it is with its secret. It costs at most one small write for each time a player is refused.

## 10. Checks

**Automated, in `pnpm check`,** with a temporary home folder and a local server in place of GitHub:

- install on an empty machine, over an existing pairing, and with each requirement missing;
- an update that works, a damaged download, a new version that never gets ready, an update cut off at each step, two at once;
- uninstall keeps the pairing, and with `--pairing` does not;
- the daily renewal of `yt-dlp`, a failed one, and the retry after a failed search;
- which endings start the player again and which do not;
- the cloud accepts the versions it says it accepts; an old player's owner sees "Update your player", and a guest does not.

**By hand, on the Product Owner's laptop:** the four points of section 1, plus changing the sound output during a song, unplugging the chosen output, and sleep and waking. Recorded in `docs/checks/`.

**Already tried on 2027-01-01** on that laptop, Ubuntu 24.04 with Brave from the snap store:

- started from a user service, Brave opens in the in-memory screen and plays sound;
- Brave plays into an output named in its environment variable `PULSE_SINK`, while the computer's own choice stays as it was;
- when that output disappears, Brave goes on playing into the computer's own choice;
- the snap moves itself out of the service's process group, so stopping the service does not by itself stop Brave. The player must close it, as it does today.

Not tried: starting before anyone has signed in, Bluetooth speakers, Brave from its own package, arm64.

## 11. Changes in other documents, once approved

- Room design 7.2 and section 9: the pairing code is shown by the installer and by `mueue status`; the cloud accepts the message version before the current one.
- Glossary: no new word. "Player" stays what it is.
- Diagrams 3 (development) and 4 (physical): where releases come from, and the service.
- README: installing the player, and publishing a release.

## 12. Left to the builder

How the program becomes one file, the format of the settings and of the "ready" sign, the service's exact options, how the outputs are listed, and the wording of messages.
