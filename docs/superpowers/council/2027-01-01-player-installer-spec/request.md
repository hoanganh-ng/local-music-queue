# Request

On 2027-01-01 the Product Owner (PO) chose to build the player's installer and updates right after the new Room layout, because the office has no TV and needs a player that is easy to install and update. They asked for an Architecture Council on the design and then on its implementation plan.

- Architect: the Claude Code session that wrote the design.
- Challenger: Codex CLI, read-only.
- Baseline: branch `docs/player-installer-design`, on dev at e81209b. 1356 passing tests.
- Fixed input: the approved room design, ARCHITECTURE, CONVENTIONS, TESTING, GLOSSARY. Earlier residuals in section 14 of the room design are closed.

## What the PO decided

- Linux first. The first release runs on the PO's own laptop. Android boxes and a 32-bit Orange Pi PC Plus were discussed and put off.
- Way A: one command, into the user's own folder, with its own Node.js, an update command and a way back to the old version.
- Recovery after a crash belongs to this step.
- Using another speaker and unpairing came first and are live (PR 67). So uninstalling removes the pairing too.
- Pace matters to the PO: earlier rounds chased rare cases and took too long.

Not decided yet, and the PO's to decide: the command name `mueue`; the player becoming "Latest" on the repository's releases page in place of the old application's v1.1.01.

## Facts checked on 2027-01-01

On the PO's laptop (Ubuntu 24.04.5, x86_64, systemd 255, PipeWire, Brave from the snap store, Xvfb installed, user lingering already on, `pactl` not installed, `wpctl` and `pw-dump` are):
- a throwaway program started with `systemd-run --user` opened Brave on Xvfb and the page's sound ran;
- with `PULSE_SINK=<node name>` Brave played into that output while the default stayed; when that output was removed, Brave went on into the default one;
- Brave's snap ran in a scope of its own, outside the service's process group.

From the publishers' sites: Node.js 24 has Linux builds for x64 and arm64, none for armv7l. Brave's package source offers amd64 and arm64. yt-dlp publishes `yt-dlp_linux` and `yt-dlp_linux_aarch64`.

In the code: the Worker refuses any player whose message version is not exactly its own, before it looks at who the player is (`apps/cloud/src/worker.ts`). The player ends with exit code 1 when Brave or its page stops, when it is outdated and when it is replaced (`apps/player/src/main.ts`, `cloud-connection.ts`). yt-dlp is downloaded once and never renewed (`yt-dlp-install.ts`).

Not tried: starting before anyone has signed in, Bluetooth outputs, Brave from its own package, arm64.
