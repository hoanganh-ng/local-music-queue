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

## Entities

| Entity | Kind | Responsible for | File |
|---|---|---|---|
| Song | type | One YouTube video as something to listen to; live streams cannot become songs | `song.ts` |
| Queue | class | Songs waiting: order, 5 per person, no duplicates, auto pick last | `queue.ts` |
| Play | class | One attempt to play one song: starting, playing, position | `play.ts` |
| PlayHistory | class | What was played or skipped; which songs seed auto picks | `play-history.ts` |
| Playback | class | Moving from waiting to playing; pause; repeated failures | `playback.ts` |
| SkipVote | class | One vote: who counts, totals, result | `skip-vote.ts` |
| Voting | class | When a vote may open; at most one at a time | `voting.ts` |
| Members | class | Who is here, their role, when last seen | `members.ts` |
| AutoQueue | class | Whether auto queue is on or resting, which pick was asked for, and which seeds were tried for it | `auto-queue.ts` |
| Room | class | One group and one speaker; owns all of the above | `room.ts` |
| Pairings | class | Pairing codes, which players belong to whom, and their names | `pairings.ts` |
| OpenRooms | class | Open and sleeping rooms and their codes: at most 20 open, one open per owner, one room per player | `open-rooms.ts` |
| AttemptLimit | class | Counting recent wrong codes, without knowing whose they are | `attempt-limit.ts` |
| Registry | class | Owns pairings, open and sleeping rooms and wrong-code limits, and keeps them consistent | `registry.ts` |

The activity log is not a class. `Room` returns typed events, and the cloud stores the latest 500 separately, so a live room never carries its log. All paths are under `packages/core/src/domain/`; tests are under `packages/core/test/domain/` with the same name and `.test.ts`.

## Domain

Object-oriented where it helps, not everywhere. Everything is typed.

| Use | For | Examples |
|---|---|---|
| Class | State that changes under rules | `Room`, `Queue`, `Play`, `SkipVote`, `Registry` |
| Read-only type | Plain values with no behaviour | `Song`, settings, log entries, results |
| Function | A decision that keeps no state | choosing an auto pick, what comes after the queue, counting votes needed |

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
- A room and the Registry each change only their own record. To affect the other, a use case asks for a named step through a port.
- Every playback command and report names the play it refers to. Repeated or late ones change nothing.

## Cloudflare free plan

- A room's live state is one small record, loaded and saved together. Never read the activity log, or one row per person or song, for a small event.
- Nothing may keep a room or the registry awake between events. Use alarms, not timers.
- Never store or send playback position on a schedule.

The usage budget is in design section 9.
