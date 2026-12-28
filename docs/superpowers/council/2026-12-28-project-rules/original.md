# Project rules

Rules for everyone who writes code here, human or AI. What we build is in `docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md`. If code and design disagree, stop and ask.

Rules marked **[auto]** must be enforced by a tool in `pnpm check`, set up together with the first code.

## 1. Layers

Dependencies point inward only. **[auto]**

| Layer | Place | Contains | May import |
|---|---|---|---|
| Domain | `packages/core/src/domain` | Entities and their rules | Domain only |
| Ports | `packages/core/src/ports` | What use cases need from outside | Domain |
| Use cases | `packages/core/src/usecases` | One user action each | Domain, ports |
| Protocol | `packages/protocol` | Messages between cloud, pages and player | Nothing of ours |
| Apps | `apps/cloud`, `apps/web`, `apps/player` | Adapters, screens, startup wiring | Core, protocol |

- `packages/core` has no runtime dependencies: no Cloudflare, YouTube, network, database or web framework. **[auto]**
- Apps never import each other. **[auto]**
- `apps/web` shows state and sends requests. It imports from core only types, never rules. **[auto]**
- `apps/web` ships inside `apps/cloud`. We deploy two things only: cloud and player.
- Adapters translate and call a use case. A product rule found in an adapter or a page is a bug.
- Each app connects its parts in one startup file. No dependency injection framework.

### Keep it small

- Add a port only for something outside our code: storage, player, clock, random.
- Add an abstraction when a second real use exists, not before.
- No plugin systems, unused options or code for features not in the design.
- A new runtime dependency needs a reason in the pull request.

## 2. Domain

Object-oriented where it helps, not everywhere. Everything is typed.

| Use | For | Examples |
|---|---|---|
| Class | Things with identity or state that changes under rules | `Room`, `Queue`, `Play`, `SkipVote`, `Registry` |
| Read-only type | Plain values with no behaviour | `Song`, settings, log entries, results |
| Function | A decision that keeps no state | choosing an auto pick, counting votes needed |

- Class state is private. It changes only through methods named after real actions, such as `queue.add(...)`. No setters.
- A method that refuses leaves the object unchanged.
- No inheritance between our classes. Combine objects instead. Classes may implement a port.
- Rooms are unloaded and reloaded all the time. Every stored class has `toSnapshot()`, returning plain typed data, and `static restore(snapshot)`. Nothing may live only in memory. Classes know nothing about storage.
- Never read the clock or generate random values. Receive them as arguments.
- An expected refusal, such as "5 already waiting", is a returned result with a stable code. Exceptions are for bugs only.
- User-facing wording belongs in the pages, not the domain.
- Numbers such as limits and timeouts live in one file: `domain/limits.ts`.

```ts
type AddSongResult =
  | { ok: true }
  | { ok: false; reason: "limit-reached" | "already-waiting" | "live-stream" };

class Queue {
  static restore(snapshot: QueueSnapshot): Queue;
  add(song: Song, addedBy: PersonId): AddSongResult;
  toSnapshot(): QueueSnapshot;
}
```

## 3. Use cases

- One file, one action, named as a verb: `add-song.ts`, `open-vote.ts`.
- A use case is a function that receives its ports. Adapters that implement a port are classes.
- Steps: load, check permission, apply domain rule, save, announce. Announce only after saving succeeds.
- Permission is checked here, never only by hiding a button.
- Every playback command and report names the play it refers to. Repeated or late ones change nothing.

## 4. Words

Use these names everywhere: code, messages, docs.

| Word | Meaning |
|---|---|
| Room | One group listening to one speaker |
| Owner / Guest | The person with the speaker / everyone else |
| Member | A person in a room, owner or guest |
| Song | A YouTube video, as something to listen to |
| Queue | Songs waiting. Never includes the current one |
| Play | One attempt to play one song |
| Auto pick | A song chosen by the app |
| Skip vote | One timed Skip or Keep vote on one play |
| Player | The program on the owner's Linux machine |
| Pairing | Tying a player to an owner's account |
| Registry | Tracks players, open rooms and codes |

## 5. Code

- TypeScript in strict mode. No `any`, no `!`, no `@ts-ignore`. **[auto]**
- Files `kebab-case.ts`; types `PascalCase`; functions and values `camelCase`. No `I` prefix. **[auto]**
- Named exports only. **[auto]**
- IDs have their own types, so a room ID cannot be passed as a person ID.
- Anything from outside is validated where it enters: messages, `yt-dlp` output, saved data, environment.
- Names say what a thing is. No `utils`, `helpers`, `manager` or `common`.
- Comments explain why, not what.
- Formatting is the tool's job, not a review topic. **[auto]**

## 6. Tests

Test the core thoroughly, everything else lightly.

| Where | What to test |
|---|---|
| Domain | Every rule and every refusal, written before the code |
| Use cases | Main path, permission, repeated or late messages, using in-memory ports |
| Adapters | A few tests that the connection works |
| Pages | Main journeys only |
| Usage | The simulated party stays within the free plan budget |

- Work on one entity at a time: list its rules, write its tests, build it, move on.
- Name tests as the rule they prove: `refuses a sixth waiting song from the same person`.
- Test behaviour through public functions, not internals. No mocking of our own domain.
- A bug fix starts with a test that shows the bug.
- No coverage target. Automated tests never contact YouTube.

## 7. Cloudflare free plan

- Never reread a whole room for one small event.
- Nothing may keep a room or the registry awake between events. Use alarms, not timers.
- Never store or send playback position on a schedule.
- A change that adds messages or storage must still pass the usage test.

## 8. Security

- No secrets in the repository. Never reuse keys from old commits.
- Never build a shell command from text. Pass arguments as a list.
- Accept only valid YouTube video IDs, never raw links, beyond the first check.
- Do not log tokens, cookies or emails.

## 9. Git

- Branch from `dev` as `feature/...`, `fix/...`, `docs/...` or `chore/...`. Merge back through a pull request.
- Commit messages: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`.
- One purpose per commit. `pnpm check` passes before every pull request.
- `main` still holds the old app. Leave it alone until the first release is decided.

## 10. Tools

pnpm workspaces, TypeScript, Vitest for tests, Biome for formatting and lint, dependency-cruiser for layer rules. `pnpm check` runs all of them.

## 11. Done means

- It does what the design says.
- The tests above exist and pass, and `pnpm check` is clean.
- Words, layers and limits follow this file.
- The design is updated if behaviour changed, with the Product Owner's approval.
