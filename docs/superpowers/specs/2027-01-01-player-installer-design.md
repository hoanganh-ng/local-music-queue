# Player installer and updates: Design

**Date:** 2027-01-01
**Status:** Approved by the Product Owner on 2027-01-01, with the two calls marked for them, after the Architecture Council had agreed. Live since 2027-01-02 ([check](../../checks/2027-01-02-player-installer.md))

Build step 5 of the [room design](2026-12-28-shared-speaker-room-design.md#11-build-order). Using another speaker and unpairing were built first ([plan](../plans/2027-01-01-another-speaker-implementation.md)), so that a new machine can take over. The room design stays the only source of product behaviour; section 11 lists what changes in it. Items marked **(call)** were chosen by the designer and may be changed at review.

## 1. Intent

Today the player runs only from the project folder, started by hand in a terminal. It stops for good when Brave crashes, and it never renews `yt-dlp`, so search breaks some day. The office needs a speaker that someone sets up once and then forgets.

The first machine is the Product Owner's own laptop, because it already has all the player needs. A machine used only for music comes later, with the same installer.

**Done when**, on that laptop:

- one pasted line installs the player, and it keeps the pairing it has now;
- the laptop restarts, and music plays in an open room with nobody touching a terminal;
- Brave is killed in the middle of a song, and the same song goes on by itself;
- `mueue update` brings in a newer release, and a broken release puts the old one back.

## 2. Goals, non-goals, anti-goals

**Goals:** install with one line; start with the machine; recover alone; update with one command and go back with another; choose the sound output; remove cleanly.

**Not now:**

- 32-bit machines, such as the Orange Pi PC Plus, and Android. Neither Brave nor Node.js 24 is published for 32-bit ARM. Android would need a player of its own.
- Updates that install themselves. Music should not stop because of an update nobody asked for.
- Distribution packages, a window or tray icon, Windows and macOS.
- **"Update your player" on the pages, and a cloud that accepts two message versions.** The room design asks for the first. Nobody can have a player that is too old before the message version changes for the first time, so both belong to that change, in the cloud alone: a player already sends its version and its secret, so released players need nothing for it. Until then the version stays 1. **(call, for the Product Owner to confirm)**

**It has failed, even if it works, if** installing needs knowledge of Node.js or Git, if an update can leave the office without music, or if the player ever touches the owner's own Brave.

## 3. Approaches considered

| Approach | Trade-off |
|---|---|
| **A. One command into the user's own folder (chosen)** | No administrator for the player, not tied to one distribution, easy to go back a version. The owner pastes one line into a terminal. |
| B. Debian package from our own repository | Updates with the system. Needs an administrator, a signing key and a package repository to look after, and covers Ubuntu and Debian only. |
| C. Container | Everything in one box. Docker must be installed first, and sound and a real browser window are awkward inside. |

The Product Owner chose A on 2027-01-01.

**Recovery** had two ways: the player restarts Brave itself, or the whole player ends and the system starts it again. The second is chosen **(call)**: it covers a crash of either one with a single mechanism, and the room already resumes a song at its last known position when a player returns.

## 4. What the owner sees

**Install.** The Home page's "Connect your speaker" shows the line to copy **(call)**:

```
curl -fsSL https://music-queue.somestuffs.workers.dev/install.sh | bash
```

It checks the machine, downloads, starts the player and ends with the pairing code and the address to enter it at. A player that is already paired says so instead. If something is missing it changes nothing and says what to install, with the exact command: Brave, `xvfb`, or a 64-bit machine with systemd. It is tested on Ubuntu 24.04; on another Linux it first checks that the Node.js it brought runs there.

It never asks for a password **(call)**. Installing Brave and `xvfb` stays the owner's own step, because it changes the whole machine.

**The command `mueue`** **(call, names included)**

| Command | Does |
|---|---|
| `mueue` or `mueue status` | Running or not and why, connected or not, paired or the pairing code, version, sound output, and how to read the log |
| `mueue update` | Updates, or says it is already the newest |
| `mueue back` | Returns to the version before, which is still there |
| `mueue sound` | Lists the outputs and asks which one; "same as the computer" is the first choice and the default |
| `mueue stop`, `mueue start` | Off until started again, also after a restart of the machine; on |
| `mueue uninstall` | Asks first, then removes everything from this machine, the pairing secret included |

**Uninstalling changes this machine only. (call, for the Product Owner to confirm)** Only the signed-in owner may change a pairing, and the terminal has no sign-in. So the question names the full way first: press **Unpair** on the Home page, then uninstall. Somebody who uninstalls without it has an account that still names this speaker, offline for good, until they press **Unpair** or **Use another speaker**. The command says that too.

**A player that is too old** stops, and `mueue status` says to update.

## 5. What is installed

Everything is in the user's own home folder.

| What | Where |
|---|---|
| Each version: our program in one file, the sound page, its own Node.js 24 | `~/.local/share/local-music-queue/versions/<version>/` |
| Which version is in use | a link, `current`, beside them |
| Pairing secret, `yt-dlp`, settings, Brave's profile | where they are today |
| The command | `~/.local/bin/mueue` |
| The background service | a systemd user service named `mueue` |

- The folder keeps today's name, so the pairing on the Product Owner's laptop carries over. The installer does not take over from a player that was started by hand: if one is running, it asks to end that one first and changes nothing.
- Node.js comes inside the download, unchanged from nodejs.org and checked against its published checksum when we build. Nothing on the owner's machine has to match.
- The version in use and the last one that worked before it are kept; older ones are deleted after a successful update. Settings stay readable for both.
- If `~/.local/bin` is not in the user's path, the installer prints the full path to type instead.

**Developing on the same laptop.** A player started from the project folder uses a folder and a Brave profile of its own **(call)**, and is meant for a local cloud. Otherwise the two would fight over one pairing and one profile. An account has one speaker, so pairing a development copy with the real address still replaces the installed one.

## 6. Running

- The service starts with the machine, also before anyone signs in. Where the system refuses that, the installer says which command allows it, and the player starts at sign-in until then.
- After a crash of the player or of Brave it starts again in about 5 seconds, then more slowly if it keeps failing, up to once a minute **(call)**. It never gives up by itself on something that may pass, such as no internet.
- It stays stopped, and `mueue status` says why, when starting again cannot help: Brave or `xvfb` is missing, the player is too old, or another copy has taken over.
- **Ready first, then connected.** The player opens its page in Brave and waits until YouTube's player is ready there. Only then does it connect to the cloud, so a player that cannot play never takes over a song. Until then the room shows "speaker offline" and keeps its song and its place in it. Today it is the other way round.
- **A song that does not start counts from the first time it was asked for,** also across restarts: the player remembers on disk which song it was asked to start and when. If that is too long ago when it returns, it reports the song as failed instead of trying again. A song that always brings Brave down is therefore skipped, and after three failures the room pauses itself, as the room design says. While the player cannot return at all, the room shows "speaker offline", as today.
- **An open page is not enough.** The page in Brave tells the player every few seconds that it is alive, on this machine only. If it stays silent for 30 seconds **(call)**, also in the middle of a song, the player ends and starts again.
- **One Brave at a time.** However the player ends, and also if its Brave hangs, the next start has the profile to itself, with no second Brave of the player's left. Normally that Brave goes with its in-memory screen, which belongs to the service. The owner's own Brave is never touched.
- The log is the system's own journal. It never holds the secret. A pairing code may appear, as the room design allows.
- A laptop that sleeps or has its lid closed plays nothing. On waking, the player connects again.

**Sound output.** The choice is kept by the output's lasting name and given to Brave alone, so the owner's calls and notifications stay where they were. Changing it restarts Brave; the song goes on. If the chosen output is missing, sound comes from the computer's own choice and `mueue status` says so **(call)**.

## 7. Updating

1. Look up the newest release. If it is the installed one, say so and stop.
2. Download it beside the current version and check its checksum. Nothing has changed yet.
3. Move the link, and restart the service. The music pauses for some seconds and the song goes on.
4. Wait up to 60 seconds for the new version to say that its page in Brave is alive with YouTube's player ready, and that it then reached the cloud.
5. If it does not, move the link back, restart, wait for the same sign from the old version, and only then say that the old version is running again and where to read why. If the old one does not get ready either, say that plainly; `mueue update` can be run again.

- Steps 3 to 5 do not depend on the terminal, which may be closed. If the machine goes off in between, the next start finishes them.
- Two updates at once must not mix; the second one says that an update is running.
- A player the owner has stopped is not updated. `mueue update` says to start it first, so that an update never starts music somebody turned off. A player that stopped because it is too old can be updated.
- Installing again with the pasted line does the same as an update.
- A new version that never gets ready has not touched the room: the old one goes on with the same song, and the songs waiting and the count of failures are as they were.
- A release that gets ready but plays badly is answered with `mueue back`, which makes the same switch the other way.

**`yt-dlp`** is renewed once a day and after a failed search or mix, then that search is tried once more, as the room design says. A new copy replaces the old one only after its checksum matches and it runs. A failed renewal keeps the old copy and is not repeated more than once an hour **(call)**.

## 8. Publishing a release

- One command in the project, `pnpm release:player`, runs `pnpm check`, builds the two downloads (x64 and arm64) with their checksums, and creates the release on GitHub. Only the Product Owner decides when, as with deploying. Before each release the same build is installed and tried with real YouTube and a real speaker, as the room design's section 10 asks.
- Releases are named `player-v0.1.0` and count up. They appear on the public releases page and become its "Latest", in place of the old application's `v1.1.01` **(call)**.
- The pasted line's script is served by our own site, as a plain file. It downloads from GitHub, which costs us nothing.
- arm64 is built, and called untested until it has run on a real arm64 machine.

## 9. Security

- Downloads use HTTPS only and are checked against the checksum published with the release. This catches a damaged download, not a stolen GitHub account; signing is left out for now **(call)**.
- The script does nothing until it has arrived whole, so a cut connection cannot run half of it.
- No text from outside becomes part of a shell command. Version names are checked against a strict shape before they are used in a path.
- The folder and the secret stay readable only by their user. The installer and `mueue` refuse to run as root.

## 10. Checks

**Automated, in `pnpm check`,** with a temporary home folder and a local server in place of GitHub:

- install on an empty machine, over an existing pairing, while a hand-started player runs, and with each requirement missing;
- an update that works, a damaged download, a new version that never gets ready, one whose page opens without YouTube's player while a song plays (same song afterwards, queue and failures unchanged), an update cut off at each step, two at once, one while the player is stopped, and going back;
- a song that is asked for, a player that dies and returns, soon and too late; the same again and again;
- a page that falls silent before and during a song;
- uninstall leaves nothing on the machine;
- the daily renewal of `yt-dlp`, a failed one, and the retry after a failed search;
- which endings start the player again and which do not.

**By hand, on the Product Owner's laptop:** the four points of section 1, plus the first installation with the room open (same pairing and room afterwards), a start of the machine with sound before anyone signs in, a frozen page and a Brave stopped as a whole during a song (one Brave afterwards), changing the sound output during a song, unplugging the chosen output, and sleep and waking. Recorded in `docs/checks/`.

**Already tried on 2027-01-01** on that laptop, Ubuntu 24.04 with Brave from the snap store:

- started from a user service, Brave opens in the in-memory screen and plays sound;
- Brave plays into an output named in its environment variable `PULSE_SINK`, while the computer's own choice stays as it was;
- when that output disappears, Brave goes on playing into the computer's own choice;
- the snap moves itself out of the service's process group, yet three seconds after the service was stopped no process of that Brave was left, presumably because its screen was gone. A hanging Brave was not tried.

Not tried: starting before anyone has signed in, Bluetooth speakers, Brave from its own package, arm64.

## 11. Changes in other documents, once approved

- Room design 7.2: the pairing code is shown by the installer and by `mueue status`. Section 9: "update your player" comes with the first change of the message version.
- Glossary: no new word. "Player" stays what it is.
- Diagrams 3 (development) and 4 (physical): where releases come from, and the service.
- README: installing the player, and publishing a release.

## 12. Left to the builder

How the program becomes one file, the format of the settings and of the "ready" sign, the service's exact options, how the outputs are listed, and the wording of messages.
