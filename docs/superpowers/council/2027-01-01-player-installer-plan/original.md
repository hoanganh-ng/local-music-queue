# Player Installer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One pasted line installs the player; it runs by itself, and `mueue` updates it, takes it back, sets its sound output and removes it.

**Architecture:** First the player itself gets sturdier: it is ready before it connects, notices a page that falls silent, and says why it stops. Then the same program gets a second face, the command `mueue`, which keeps versions in folders and lets systemd run one of them. A switch between versions is a systemd job of its own, run by the version that worked last. A small shell script only checks, downloads and hands over.

**Tech Stack:** As today. `esbuild` 0.28.2, already in our lockfile, becomes a development dependency of `apps/player`.

**Spec:** [Player installer and updates](../specs/2027-01-01-player-installer-design.md), approved on 2027-01-01. Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

## Global Constraints

- Branch `feature/player-installer` from `dev`. Tasks in order; task 9 may go beside 7 and 8.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. If a step contradicts the design, a rule or the code, stop and ask.
- Names, values, wording and named tests here are fixed. Bodies and private names are the builder's. A named test without code says its whole assertion in its name.
- `PLAYER_VERSION` stays 1. No message to the cloud changes, and no cloud code.
- No test contacts YouTube, GitHub, nodejs.org or the real systemd, or touches the real home folder. Stand-ins, as in `apps/player/test`.
- Programs are started with a list of arguments, never through a shell. The secret is never printed, logged or put in the state file.
- The Product Owner's player is running on this laptop from this project folder, with the profile `~/snap/brave/common/local-music-queue`. Never stop it, and never use its folder or profile.
- Every task: write its tests, see them fail for the missing behaviour, implement, see them pass, run `pnpm fix && pnpm check`, and commit only the task's files. The co-author line names the model that wrote the commit.

**Found out on this laptop on 2027-01-01 (systemd 255, Brave snap):**

- `RestartSteps` counts all restarts since the last start by hand, also after hours of good running. `systemctl --user reset-failed mueue` sets the count to 0 while the service runs.
- A frozen Brave stays after its service and its screen have gone. Signals sent to its processes directly are refused. `systemctl --user kill --signal=SIGKILL <its scope>` ends it, though that command itself exits with 1. The scope is the last part of `/proc/<process>/cgroup`, `snap.brave.brave-<id>.scope`.
- With `PULSE_SINK` naming an output that does not exist, the sound goes to the computer's own choice.
- This account is not in the group `audio`, and the sound device is opened for the person signed in at the screen. So before sign-in there is probably no sound. Task 10 finds out.

## Review Focus

- No internet when the machine starts, or for hours: the player waits without restarting, and plays once it is back. (Task 1)
- The laptop sleeps in the middle of a song or an update: the time asleep does not count as silence. (Task 1)
- The owner's own Brave is open while the player's hangs: only the player's is ended. (Task 2)
- The disk is full, or the download breaks off: the old version plays on and no half version is left. (Task 7)
- A home folder with a space in its name. (Tasks 6 and 8)

---

### Task 1: Ready first, then connected

**Files:** `apps/player/src`: `sound-page-rules.js`, `sound-page.js`, `sound-server.ts`, `cloud-connection.ts`, `main.ts`; new `session.ts` (the class `Session`, moved out of `main.ts`). Their tests and `test/stand-in-browser.ts`.

**Interfaces — Produces:**

- Page to player: `POST report` with `{ "type": "alive", "isReady": boolean }`.
- `sound-page-rules.js`: `class PageLife { constructor(clock: Clock, report, reload: () => void); connected(): void; ready(): void; left(): void }`
- `startSoundServer(onEvent, now = () => performance.now())` answers `page(): { readonly aliveAt: number | null; readonly isReady: boolean }` in place of `isPageOpen`.
- `cloud-connection.ts`: `onState?: (state: CloudState) => void` in place of `onReady`; `type CloudState = { type: "connecting" } | { type: "pairing"; code: string } | { type: "paired" }`.
- `startPlayer` takes `onState?: (state: PlayerState) => void`; `type PlayerState = { readonly isReady: boolean; readonly cloud: CloudState }`. `isReady` means: the page is ready, and `cloud` is `pairing` or `paired` now.

**Rules:**

- The page says it is alive when its stream opens, when YouTube's player becomes ready, and every 5 seconds. A page that was told to leave says nothing more.
- A page whose YouTube player is not ready 30 seconds after loading loads itself again. This is how it gets over a missing connection.
- A page that attaches counts as alive at that moment and not ready until it says so.
- The player opens the browser at once, and connects to the cloud when the page is ready for the first time. Waiting for that has no limit as long as the page is alive.
- Alive is measured with `performance.now()`, which stands still while the machine sleeps. Silence of `pageMs` (30 seconds), before or after connecting, ends the player with code 1 and "The player's page in the browser stopped answering."

**Tests:**

- `sound-page.test.ts`: `a page says it is alive at once and every 5 seconds`; `it says it is ready once YouTube's player is`; `without YouTube's player it loads again after 30 seconds`; `once ready it never loads again`; `a page that was told to leave is silent`.
- `sound-server.test.ts`: `a page that connects is alive and not ready`; `an alive report moves the time and says whether it is ready`.
- `cloud-connection.test.ts`: `tells connecting, the pairing code and paired, and connecting again after a loss`. It replaces the test of `onReady`.
- `main.test.ts`: `the cloud is not asked before the page is ready` (no socket while the stand-in says `isReady: false` for longer than `pageMs`, and the player goes on; one socket after it says true); `a page that falls silent before the connection ends the player with code 1`; `a page that falls silent during a song ends the player with code 1`. They replace the two tests that open the browser after the first message. `stand-in-browser.ts` gets the options `isReadyFile` (ready once that file exists) and `silentFile` (silent once it exists).

- [ ] Tests, code, checks, commit: `feat: get ready before connecting, and notice a silent page`

### Task 2: One Brave at a time, and a reason for stopping

**Files:** new `apps/player/src/profile-holder.ts`, `stop-reasons.ts`; `browser.ts`, `session.ts`, `cloud-connection.ts`, `main.ts`; their tests.

**Interfaces — Produces:**

- `stop-reasons.ts`: `const STOP_CODES = { outdated: 20, replaced: 21, "no-browser": 22, "no-screen": 23 } as const`; `type StopReason = keyof typeof STOP_CODES`; `class CannotRun extends Error { readonly reason: StopReason }`.
- `profile-holder.ts`: `isProfileInUse(profile)`, moved from `browser.ts`; `endHolder(profile: string, systemctl = "systemctl"): Promise<void>`.
- `connect`'s `exit: (message: string, reason: StopReason) => void`. `startPlayer` ends with that reason's code. Every other failure stays code 1.

**Rules:**

- `endHolder` looks at the process that holds the profile, and acts only if `isProfileInUse` says it is the player's. In a scope matching `^snap\.brave\.brave-[0-9a-f-]+\.scope$` it ends the scope through `systemctl --user kill --signal=SIGKILL`; otherwise it ends the process. It ignores that command's exit code, waits up to 5 seconds until the profile is free, and otherwise throws "The browser could not be closed."
- `openWhenProfileFree` calls it when the profile is still in use after `retryForMs`, before opening. `endBrowser` takes the profile and calls it in place of its last `SIGKILL` when the profile is still held.
- "No usable browser" is `no-browser`. Only a missing program `Xvfb` is `no-screen`: "Xvfb is missing. Install the package xvfb." An `Xvfb` that fails to start is code 1.

**Tests:** `a holder in a snap scope is ended through its scope`, with a stand-in `systemctl` and a `/proc` folder passed in; `a holder outside a snap is killed`; `a browser with another profile is never ended`; `a frozen older copy is ended before the new one opens`; `each reason ends with its own code` (20, 21, 22, 23); `an Xvfb that fails to start ends with code 1`.

- [ ] Tests, code, checks, commit: `feat: clear a frozen browser, and say why the player stops`

### Task 3: A song counts from the first time it was asked for

**Files:** new `apps/player/src/asked-song.ts`; `speaker.ts`, `cloud-connection.ts`, `main.ts`; their tests.

**Interfaces — Produces:** `class AskedSong { constructor(folder: string); firstAskedAt(play: PlayId, now: number): number; started(play: PlayId): void }`, kept in `<folder>/asked.json` as `{ play, at }`. `Speaker` and `connect` take it as `asked`.

**Rules:**

- `firstAskedAt` gives the time kept for that play. For any other play it keeps `now` and gives it. A missing or broken file, a file that cannot be written and a time in the future all count as first asked now: this must never stop the music.
- `Speaker` gives a song what is left of its 45 seconds. With nothing left it does not touch the sound and reports `failed`, "The song took too long to start".
- `started` forgets it, so a song that was playing gets its full time again after a crash.

**Tests:** `a song asked for again after 20 seconds has 25 left`; `a song asked for 45 seconds ago fails without a sound`; `a song that had started gets its full time again`; `another song starts its own time`; `a broken file counts as never asked`; `a clock set back does not fail a song`.

- [ ] Tests, code, checks, commit: `feat: count a song's start across restarts`

### Task 4: `yt-dlp` renews itself

**Files:** `apps/player/src/yt-dlp-install.ts`; new `yt-dlp-renewal.ts`; `main.ts`; their tests.

**Interfaces — Produces:** `class YtDlpRenewal { constructor(deps: { path: string; fetch: typeof globalThis.fetch; now: () => number; runs: (path: string) => Promise<boolean> }); renewIfOld(): Promise<void>; withRenewal<T>(find: () => Promise<T | null>): Promise<T | null> }`

**Rules:**

- A renewal reads the published checksums. If ours is still the newest, nothing is downloaded. Otherwise it downloads, checks the checksum, runs the new copy with `--version`, and only then puts it in place of the old one. Any failure keeps the old one.
- The file's own modification time is when it was last known to be the newest; a check that finds nothing new sets it to now. `renewIfOld` acts after 24 hours, and is called after connecting and every hour.
- At most one attempt an hour, whatever asks for it. Requests during a renewal wait for that one.
- `withRenewal` tries again once, and only if a new copy is in place. Search and mix go through it; looking up one link does not, because a missing video is an ordinary answer there. The cloud gives up after 15 seconds, so a second try may come too late for that search and only helps the next one.
- Limits: 10 seconds for the checksums, 2 minutes for the program.

**Tests:** `the newest copy is not downloaded again`; `a new copy replaces the old one only after it has run`; `a wrong checksum keeps the old copy`; `a copy that does not run keeps the old one`; `a failed search renews and tries once more`; `a failed search without a new copy is not tried again`; `a second failure within the hour asks nobody`; `a copy older than a day is renewed, a younger one is not`; `two failures at once renew once`.

- [ ] Tests, code, checks, commit: `feat: renew yt-dlp daily and after a failed search`

### Task 5: Its own folder for development, the sound output and the state file

**Files:** new `apps/player/src/settings.ts`, `sound-outputs.ts`, `state-file.ts`, `version.ts`; `main.ts`, `browser.ts`, `session.ts`; their tests.

**Interfaces — Produces:**

```ts
// startPlayer's new options; name decides the folder and the profile's folder
name?: "local-music-queue" | "local-music-queue-dev"; output?: string | null;

// settings.ts, <folder>/settings.json; a missing or broken file gives { output: null, turnedOnLingering: false }
type Settings = { output: string | null; turnedOnLingering: boolean };
readSettings(folder: string): Promise<Settings>; writeSettings(folder: string, settings: Settings): Promise<void>;

// sound-outputs.ts, from the program pw-dump; null when it is missing or fails
listOutputs(run: RunProgram): Promise<readonly { name: string; description: string }[] | null>;

// version.ts
type Version = string & { readonly brand: "Version" };
parseVersion(text: string): Version | null;      // ^\d{1,4}(\.\d{1,4}){2}$
isNewer(a: Version, b: Version): boolean;         // by number: 0.10.0 is newer than 0.9.0

// state-file.ts
type SavedState = PlayerState & { version: Version };
writeState(path: string, state: SavedState): Promise<void>; readState(path: string): Promise<SavedState | null>;
```

**Rules:**

- `pnpm player` uses the name `local-music-queue-dev` and the address `http://localhost:8787` unless `MUSIC_QUEUE_ADDRESS` says otherwise. `startPlayer` without options keeps today's folder and address, for the installed player.
- A chosen output is given to Brave alone as `PULSE_SINK`, also when it is not there now.
- An output is a node of `pw-dump` whose `media.class` is `Audio/Sink`, with its `node.name` and `node.description`.
- The state file is readable by its user only and replaced whole. It may hold the pairing code, never the secret.

**Tests:** `a development copy uses a folder, profile and address of its own`; `the chosen output reaches the browser and nothing else`; `outputs are read from pw-dump`; `a missing pw-dump gives null`; `a broken settings file gives the defaults`; `a version outside the strict shape is refused` (`../x`, `1.2`, `1.2.3-a`, empty); `a state file is readable by its user only`.

- [ ] Tests, code, checks, commit: `feat: choose the sound output, and keep development apart`

### Task 6: Versions, and switching between them

**Files:** new folder `apps/player/src/installed/`: `places.ts`, `service.ts`, `versions.ts`, `switch-version.ts`; their tests.

**Interfaces — Produces:**

```ts
// places.ts
placesIn(home: string, runtime: string): Places;
// folder       <home>/.local/share/local-music-queue, and in it:
//   versions, current, previous, switcher, switchFile (switch.json), switchResult (switch-result.json)
// command      <home>/.local/bin/mueue
// units        <home>/.config/systemd/user
// snapProfile  <home>/snap/brave/common/local-music-queue
// state        <runtime>/mueue/state.json

// service.ts
type ServiceView = { isInstalled: boolean; isEnabled: boolean; isRunning: boolean; exitStatus: number; isSwitching: boolean };
type Service = {
  view(): Promise<ServiceView>; reload(): Promise<void>; turnOn(): Promise<void>; turnOff(): Promise<void>;
  restart(): Promise<void>; restartIfRunning(): Promise<void>; runSwitch(): Promise<void>; remove(): Promise<void>;
};
systemdService(run: RunProgram): Service;

// versions.ts
versionAt(link: string): Promise<Version | null>;
addVersion(places: Places, from: string, version: Version): Promise<void>;
pointTo(link: string, target: string): Promise<void>;
use(places: Places, version: Version): Promise<void>;   // unit files and the command from that version, then the link current
keepOnly(places: Places, versions: readonly Version[]): Promise<void>;

// switch-version.ts
type SwitchResult = { outcome: "switched" | "returned" | "neither"; from: Version; to: Version };   // from and to as the owner asked
beginSwitch(places: Places, service: Service, to: Version): Promise<SwitchResult>;
finishSwitch(deps: { places: Places; service: Service; isReady: (version: Version, limitMs: number) => Promise<boolean> }): Promise<void>;
```

**Rules:**

- `turnOn` enables `mueue` and `mueue-switch` and starts `mueue`. `turnOff` is `disable --now` of `mueue` alone. Installed but not enabled means the owner has stopped it. `isSwitching` is true while the unit `mueue-switch` is active or activating.
- `addVersion` copies into `versions/.part-<process>` and renames, so a folder with a version's name is always complete; one that exists is left as it is. `pointTo` replaces the link in one step.
- `beginSwitch`: link `switcher` to the version in use, write `switch.json` as `{ from, to, isReturn: false }`, run the unit `mueue-switch` and wait for it, read `switch-result.json`.
- `finishSwitch` runs as the version in use before. It does everything again from `switch.json`, so the unit can simply run again after the machine went off: `use`, `reload`, `restart`, wait up to 60 seconds for a state file with that version and `isReady`.
  - Ready: `previous` links to `from`, other versions go, outcome `switched`.
  - Not ready: write `{ from, to, isReturn: true }` and do the same with `from`. Outcome `returned`, or `neither` if that one is not ready either. A return is never returned from, and changes neither `previous` nor which versions are kept.
  - The result is written before `switch.json` is removed.

**Tests**, with an in-memory `Service` and a temporary home folder named `a home`:

- `a switch that gets ready keeps the two versions and links the older as previous`
- `a version that never gets ready is taken back`: `current` and the unit files are the old ones, and `previous` is unchanged
- `neither version ready is said so`
- `a switch cut off after any step ends complete when it runs again`: stop after each change to a file or the service in turn, run `finishSwitch` again, expect `switched`; the same for a return, expect `returned`
- `a switch does not take an older state file for the new version's`; `a half copied version is never used`

- [ ] Tests, code, checks, commit: `feat: keep the player in versions and switch between them`

### Task 7: The command `mueue`

**Files:** in `apps/player/src/installed/`: `program.ts` (the entry), `run-player.ts`, `releases.ts`, `install.ts`, `update.ts`, `show-status.ts`, `choose-output.ts`, `uninstall.ts`; tests.

**Interfaces — Consumes:** everything from tasks 5 and 6. **Produces:**

- `program.ts <command>`: `run` (the service), `switch` (the switch unit), `install`, and the owner's `status` (also without a word), `update`, `back`, `sound`, `stop`, `start`, `uninstall`. Anything else prints these with one line each and exits with 2.
- `releases.ts`: `newestVersion(fetch, base): Promise<Version>`, from where `<base>/latest` redirects to, `…/tag/player-v<version>`; `download(fetch, base, version, into: string): Promise<void>` of `<base>/download/player-v<version>/player-linux-<x64|arm64>.tar.gz`, checked against `SHA256SUMS` beside it, unpacked with `tar`.
- `base` is `https://github.com/hoanganh-ng/local-music-queue/releases`, or `MUSIC_QUEUE_RELEASES`. Every address, also after redirects, must be `https:`, or `http:` on `127.0.0.1`.

**Rules and wording:**

- **run** starts the player with the saved output, writes `state.json` at every change, and runs `systemctl --user reset-failed mueue` once it has been ready for a minute, so that a later crash again waits 5 seconds.
- **install** runs from the folder the script unpacked. As root: "Run this as yourself, not as root." If `mueue` is not installed and the player's profile is in use: "A player started by hand is running. End it, then paste the line again. Nothing was changed." First time: `addVersion`, `use`, `loginctl --no-ask-password enable-linger` (`turnedOnLingering` notes whether it was off before), `turnOn`, wait up to 5 minutes, because `yt-dlp` may have to be downloaded. Same version again: `use`, `restart`, wait. Another version: as **update**.
- It ends with the status. Where lingering is refused: "To start before anyone signs in, run: sudo loginctl enable-linger <user>". Where `~/.local/bin` is not in `PATH`: "Type it in full: <path>/mueue".
- **update**: "This is already the newest version, <version>." unless the newest is newer. Otherwise download beside the others, `addVersion`, `beginSwitch`, and say: "Updated to <to>."; "<to> did not start. <from> is running again. To see why: <log line>"; or "Neither <to> nor <from> started. To see why: <log line> Then try: mueue update".
- **back** is the same switch to `previous`: "There is no earlier version here." when there is none. Afterwards the two have changed places.
- **update**, **back** and **install** refuse while the owner has stopped the player: "The player is stopped. Start it first: mueue start". One that stopped because it is too old is enabled, so it goes on.
- While `isSwitching`, every command except `status` says "An update is running. Try again in a minute." and exits with 1.
- **status** prints, in this order: `Mueue player <version>`; one line from the table; the pairing code with the address to enter it at, if there is one; `Sound output: <description>`, "same as the computer", or "<name>, which is not there now. Sound goes to the computer's own choice."; `Log: journalctl --user -u mueue -n 50`.

| Seen | Line |
|---|---|
| ready, paired | Running and paired. |
| ready, pairing | Running, waiting to be paired. |
| running, not ready | Starting, or waiting for the internet. |
| not enabled | Stopped by you. Start it with: mueue start |
| code 20 | Stopped. Update it with: mueue update |
| code 21 | Stopped. Another copy of this player has taken over. |
| code 22, 23 | Stopped. Install Brave, then: mueue start · Stopped. Install xvfb, then: mueue start |
| anything else | Starting again after a problem. |

- **sound** lists "1. Same as the computer" and the outputs, asks for a number, saves it and restarts the player only if it runs. Another answer changes nothing.
- **uninstall** asks: "This removes the player from this computer. To free your account too, first press Unpair on the Home page. Type yes to go on:". On anything but `yes`, or without a terminal, it changes nothing. It stops and removes both units, the folder, both profile folders, lingering if we turned it on, and the command last. It ends with: "Removed. If you did not press Unpair, your account still shows this speaker as offline until you do."

**Tests**, with a release server on `127.0.0.1`, an in-memory `Service` and stand-in programs:

- `a first installation ends with the pairing code`; `over an existing pairing the secret stays and no code is shown`; `a player started by hand is left alone and nothing is changed`; `root is refused`; `installing the same version again repairs it`
- `an update runs the new version`; `a damaged download changes nothing`; `a download that breaks off leaves no half version`; `a full disk leaves the old version running` (a stand-in `tar` that fails); `an older newest release is not an update`; `a redirect to plain http is refused`
- `a stopped player is not updated, taken back or installed over`; `a player that is too old can be updated`; `while a switch runs every command but status refuses`
- `back and back again change places`; each line of the table; `a missing output is said so`
- `uninstalling leaves nothing in the home folder`, comparing it with the list from before the installation; `anything but yes changes nothing`

- [ ] Tests, code, checks, commit: `feat: the command mueue`

### Task 8: The release and the pasted line

**Files:** new `apps/player/release/`: `build-release.ts`, `publish-release.ts`, `mueue`, `mueue.service`, `mueue-switch.service`; new `apps/web/public/install.sh`; `package.json`, `apps/player/package.json` (version `0.1.0`, `esbuild`), `apps/player/tsconfig.json`; tests `apps/player/test/install-script.test.ts`, `build-release.test.ts`.

**What a release holds:** `player-linux-x64.tar.gz`, `player-linux-arm64.tar.gz`, `SHA256SUMS`. Each archive, without a folder around it: `node`, `node-LICENSE`, `program.js`, `sound-page.html`, `sound-page.js`, `sound-page-rules.js`, `version`, and the three files below, unchanged.

```sh
#!/bin/sh
# mueue: linked from ~/.local/bin
folder="$HOME/.local/share/local-music-queue"
case "${1:-status}" in
  status) ;;
  *) exec 9>"$folder/.lock"
     flock -n 9 || { echo "An update is running. Try again in a minute."; exit 1; } ;;
esac
exec "$folder/current/node" "$folder/current/program.js" "$@"
```

```ini
# mueue.service
[Unit]
Description=Mueue player
StartLimitIntervalSec=0

[Service]
ExecStart="%h/.local/share/local-music-queue/current/node" "%h/.local/share/local-music-queue/current/program.js" run
Restart=on-failure
RestartSec=5
RestartSteps=5
RestartMaxDelaySec=60
RestartPreventExitStatus=20 21 22 23
RuntimeDirectory=mueue
RuntimeDirectoryMode=0700
KillMode=mixed
TimeoutStopSec=30

[Install]
WantedBy=default.target
```

```ini
# mueue-switch.service
[Unit]
Description=Mueue player, finishing an update
ConditionPathExists=%h/.local/share/local-music-queue/switch.json

[Service]
Type=oneshot
ExecStart="%h/.local/share/local-music-queue/switcher/node" "%h/.local/share/local-music-queue/switcher/program.js" switch

[Install]
WantedBy=default.target
```

`mixed` lets the player close its page before the rest is ended.

**Rules:**

- `pnpm build:player` bundles `program.ts` with esbuild (ES module, Node 24), downloads Node.js 24.24.0 for both processors from nodejs.org, checks it against that version's `SHASUMS256.txt`, and writes the three files to `apps/player/dist/`. The downloaded Node.js is kept there for the next build.
- `pnpm release:player` is `pnpm check && pnpm build:player && node apps/player/release/publish-release.ts`. The last refuses when there are uncommitted changes, when this commit is not on `origin/dev`, or when the tag exists. It creates `player-v<version>` with `gh release create --prerelease --target <commit>`, so that nobody gets it yet, and prints two lines: the one that installs exactly this version, and `gh release edit player-v<version> --prerelease=false --latest`, which gives it to everybody. **The same files are tried and then published.**
- `install.sh` puts everything in functions and calls `main` on its last line. In order, and before anything is changed: not root; `uname` is Linux; `x86_64` or `aarch64`; `systemctl --user show-environment` works; `curl`, `tar`, `gzip`, `sha256sum` and `flock` are there; `brave-browser` or `/snap/bin/brave`; `Xvfb`. What is missing is listed together, with "sudo snap install brave" and "sudo apt install xvfb" on Ubuntu and Debian, and the package's name elsewhere.
- Then: the lock; the version, from `MUSIC_QUEUE_VERSION` or the newest release, checked against the strict shape; the download into a folder from `mktemp -d` that is removed at the end, also on failure; the checksum; `node --version` of what came; and `node program.js install` with its input from `/dev/null`. `curl` runs with `--proto '=https' --proto-redir '=https'`, except for a `MUSIC_QUEUE_RELEASES` on `127.0.0.1`.

**Tests** of the script run `bash install.sh` with a temporary home named `a home`, a `PATH` of stand-ins, a local release server and an archive whose `node` starts the Node.js that runs the tests:

- `the pasted line installs and shows the pairing code`; `it works in a home folder with a space`
- `each missing requirement is named and nothing is changed`; `everything missing is listed at once`
- `a script that arrives cut off does nothing`, cut at every tenth of its length
- `a wrong checksum changes nothing`; `a Node.js that does not run here is said so`; `a second installation at the same time says an update is running`
- `the command works from any folder`; `the archive holds exactly the ten files`; `the program in it starts without the project folder`
- `publishing refuses uncommitted changes, a commit that is not on dev and a version that exists`, with a stand-in `git` and `gh`

- [ ] Tests, code, checks, commit: `feat: build the player's release and its install line`

### Task 9: The line on the Home page

**Files:** `apps/web/src/speaker-panel.tsx`, its styles, test and gallery state.

**Rules:** in "Connect your speaker", step 1 keeps its sentence and gets below it the line `curl -fsSL <location.origin>/install.sh | bash` in the code style, with a button "Copy" that says "Copied" for 2 seconds. Where copying is refused, the line is selected instead. Step 2 becomes "It shows a pairing code. Later, `mueue status` shows it again." The line may scroll inside its own box; the page never scrolls sideways at 320 pixels. The page design's rules on buttons, spacing and icons apply.

**Tests:** `the install line names this site`; `copying says so, and the words come back after 2 seconds`; `where copying is refused the line is selected`.

- [ ] Tests, code, checks, gallery at 320, 390 and 1280 pixels in light and dark, commit: `feat: show how to install the player`

### Task 10: Documents, and the checks by hand

**Documents:** room design 7.2 and section 9 as section 11 of the spec says; README: installing, `mueue`, `pnpm player` for a local cloud, publishing a release; diagrams 3 and 4 with `depends-on.json`; the spec's status.

**Order, each step only after the Product Owner says so:** merge into `dev`; `pnpm release:player`; end the hand-started player with `systemctl --user stop mueue-player`; install with the printed line and the project's own `install.sh`; the checks; give the release to everybody; deploy the cloud, which brings `install.sh` and the line on Home.

**Checks by hand,** recorded in `docs/checks/` without names or emails: everything in section 10 of the spec, and

- kill the player, and kill Brave, during a song: it goes on within 60 seconds, and one Brave of the player's is left;
- freeze Brave during a song, `systemctl --user kill --signal=SIGSTOP <its scope>`: the same within 90 seconds;
- an update to a trial version that never gets ready, built with a changed `program.js` and served from `127.0.0.1`: the old one is back with the same song, and the queue as it was;
- close the terminal, and in a second round restart the machine, in the middle of an update;
- start the machine and do not sign in: is there sound? If not, try again after `sudo usermod -aG audio <user>`. If that is what it takes, the installer says so beside the line on lingering, and the spec says it too.

- [ ] Documents, checks, record, commit: `docs: the player's installer`
