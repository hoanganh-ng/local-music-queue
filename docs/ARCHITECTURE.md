# Architecture

How the code is organised and why. Behaviour and system overview are in the [design](superpowers/specs/2026-12-28-shared-speaker-room-design.md).

Breaking a sentence marked **[auto]** must make `pnpm check` fail, from the first code on. Review covers the rest.

## Layers

Dependencies point inward only. **[auto]**

| Layer | Place | Contains | May import |
|---|---|---|---|
| Domain | `packages/core/src/domain` | Entities and their rules | Domain only |
| Ports | `packages/core/src/ports` | What use cases need from outside | Domain |
| Use cases | `packages/core/src/usecases` | One user action each | Domain, ports |
| Protocol | `packages/protocol` | Messages between cloud, pages and player | Nothing of ours |
| Apps | `apps/cloud`, `apps/web`, `apps/player` | Adapters, screens, startup wiring | Core, protocol |

- `packages/core` imports no outside packages and compiles without browser, Node or Cloudflare types, so `fetch` and timers do not exist there. **[auto]** Tests are exempt.
- Apps never import each other. **[auto]**
- `apps/web` imports only types from core. **[auto]**
- `apps/web` ships inside `apps/cloud`. We deploy two things only: cloud and player.
- A product rule found in an adapter or a page is a bug.
- Each app connects its parts in one place at startup. No dependency injection framework.

## Keep it small

- Add a port only for something outside our code: storage, player, clock, random. Add any other abstraction when a second real use exists.
- No plugin systems, unused options or code for features not in the design.
- A new runtime dependency needs a reason in the pull request.

## Domain

Object-oriented where it helps, not everywhere. Everything is typed.

| Use | For | Examples |
|---|---|---|
| Class | State that changes under rules | `Room`, `Queue`, `Play`, `SkipVote`, `Registry` |
| Read-only type | Plain values with no behaviour | `Song`, settings, log entries, results |
| Function | A decision that keeps no state | choosing an auto pick, counting votes needed |

- Class state is private. It changes only through methods named after real actions, such as `queue.add(...)`. No setters.
- A method that refuses leaves the object unchanged.
- No inheritance between our classes. Combine objects instead.
- Rooms are unloaded and reloaded all the time. Save anything that cannot be worked out again or safely lost. A saved class can be turned into plain typed data and rebuilt from it, on its own. Classes know nothing about storage.
- Never read the clock or generate random values. Receive them as arguments. `Date` is banned in core. **[auto]**
- An expected refusal is a returned result with a stable code, such as `{ ok: false, reason: "limit-reached" }`. Exceptions are for bugs only.
- User-facing wording belongs in the pages, not the domain.
- Product numbers, such as limits and timeouts, live in one file: `domain/limits.ts`.

## Use cases

- One file, one action, named as a verb: `add-song.ts`, `open-vote.ts`.
- A use case is a function that receives its ports.
- Load only what is needed, check permission (hiding a button is not enough), apply the domain rule. Save and announce only real changes, and announce only after saving succeeds.
- Every playback command and report names the play it refers to. Repeated or late ones change nothing.

## Cloudflare free plan

- A room's live state is one small record, loaded and saved together. Never read the activity log, or one row per person or song, for a small event.
- Nothing may keep a room or the registry awake between events. Use alarms, not timers.
- Never store or send playback position on a schedule.

The usage budget is in design section 9.
