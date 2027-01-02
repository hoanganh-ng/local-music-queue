# Local Music Queue

Its pages are called **Mueue**.

One speaker, one room, everyone picks the music.

Someone with a speaker starts a room. People around them scan a QR code, sign in with Google and add songs from YouTube. Everyone listens together. If nobody has time to pick, the app keeps the music going.

## What matters

- Anyone with a speaker can start a room.
- Guests install nothing.
- The room decides together: guests can vote to skip a song.
- It is easy to deploy, update and extend, and hosting is free.

The first version is for the Product Owner and people they know. It plays sound only, no video.

## How it fits together

- **Cloud:** rooms, rules and web pages, on Cloudflare's free plan.
- **Player:** a small Linux program beside the speaker. It finds songs and plays them with YouTube's own player, with or without a screen.

## Status

Guests find songs by words or a YouTube link and the speaker plays them. When no one has a song waiting, similar songs follow. People can remove their own waiting songs, and guests can vote to skip the current one. The owner can reorder the queue, skip, pause, set the volume and switch similar songs off. They can pair several speakers, name each one and choose on the Home page which one plays. Everyone can read what happened in the room, as a chat. The pages follow the [page design](docs/superpowers/specs/2026-12-31-page-design.md). The player is installed with one line and updated with one command. The Big screen comes last. It runs at https://music-queue.somestuffs.workers.dev, for the Product Owner and people they know.

### The speaker computer

It needs Linux with systemd on a 64-bit machine, Brave and the packages `xvfb` and `curl`. Ubuntu 24.04 is what we test on. The Home page shows the line that installs the player:

```sh
curl -fsSL https://music-queue.somestuffs.workers.dev/install.sh | bash
```

It ends with the pairing code, unless this computer is paired already. From then on the player starts with the computer. Where the system does not allow that before somebody signs in, the installer shows the command that does. The command `mueue` looks after it: `mueue status`, `update`, `back`, `sound`, `stop`, `start` and `uninstall`.

### Working on it

With Node.js 24 and pnpm 11.4.0, install dependencies and run the checks.

```sh
pnpm install
pnpm check
```

### On this computer

Put these in `apps/cloud/.dev.vars`, which git ignores:

```sh
PUBLIC_URL=http://localhost:8787
SESSION_KEY=<any long random text>
GOOGLE_CLIENT_SECRET=<from the Google console>
```

Then run the cloud with its pages, and the player in a second terminal:

```sh
pnpm dev
pnpm player
```

`pnpm player` connects to this local cloud and keeps its own folder, secret and browser profile, so it can run beside an installed player. It shows a pairing code. Enter it on the Home page, then start a room.

To look at every state of the pages without a cloud or player, run `pnpm --filter @lmq/web gallery`.

### Deploying

`pnpm deploy:cloud` checks everything, builds the pages and deploys both. Only the Product Owner decides when.

It needs the Wrangler profile `music-queue` and the account ID in `apps/cloud/.env`, which git ignores: `CLOUDFLARE_ACCOUNT_ID=<ID>`. `pnpm exec wrangler whoami` in `apps/cloud` shows both.

### Releasing the player

Only the Product Owner decides when. Raise the version in `apps/player/package.json`, merge it into `dev`, then run `pnpm release:player` there. It checks everything, builds the downloads for both processors and puts them on GitHub as a pre-release, which nobody gets yet.

It prints two lines: one installs exactly these files for a try with a real speaker, the other gives the same files to everybody. `pnpm build:player <version> <folder>` only builds.

## Documents

| Read | For |
|---|---|
| [Design](docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md) | What it does, screen by screen and rule by rule |
| [Diagrams](docs/diagrams/README.md) | The system in pictures |
| [Architecture](docs/ARCHITECTURE.md) | How the code is organised |
| [Conventions](docs/CONVENTIONS.md) | Code style, security, git, tools |
| [Testing](docs/TESTING.md) | What we test and how |
| [Glossary](docs/GLOSSARY.md) | What our words mean |
| [AGENTS.md](AGENTS.md) | Guide for AI agents |
