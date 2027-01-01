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

Guests find songs by words or a YouTube link and the speaker plays them. When no one has a song waiting, similar songs follow. People can remove their own waiting songs, and guests can vote to skip the current one. The owner can reorder the queue, skip, pause, set the volume and switch similar songs off. On the Home page they can move to another speaker or unpair the one they have. Everyone can read what happened in the room, as a chat. The pages follow the [page design](docs/superpowers/specs/2026-12-31-page-design.md). An installer with updates for the player comes next, and the Big screen last. It runs at https://music-queue.somestuffs.workers.dev, for the Product Owner and people they know.

The speaker computer needs Brave and the package `xvfb`.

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
MUSIC_QUEUE_ADDRESS=http://localhost:8787 pnpm player
```

The player shows a pairing code. Enter it on the Home page, then start a room.

To look at every state of the pages without a cloud or player, run `pnpm --filter @lmq/web gallery`.

### Deploying

`pnpm deploy:cloud` checks everything, builds the pages and deploys both. Only the Product Owner decides when.

It needs the Wrangler profile `music-queue` and the account ID in `apps/cloud/.env`, which git ignores: `CLOUDFLARE_ACCOUNT_ID=<ID>`. `pnpm exec wrangler whoami` in `apps/cloud` shows both.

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
