# Local Music Queue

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

The first round is built and tested: a guest adds a song by its link and the speaker plays it. It is not deployed yet.

The speaker computer needs Brave and, without a monitor, the package `xvfb`.

With Node.js 24 and pnpm 11.4.0, install dependencies and run the checks.

```sh
pnpm install
pnpm check
```

Only deploying needs the Cloudflare account. Put its ID in `apps/cloud/.env`, which git ignores: `CLOUDFLARE_ACCOUNT_ID=<ID>`. `pnpm exec wrangler whoami` in `apps/cloud` shows it.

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
