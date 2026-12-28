# Project rules

Rules for everyone who writes code here, human or AI. What we build is in `docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md`. If code and design disagree, stop and ask.

Breaking a sentence marked **[auto]** must make `pnpm check` fail, from the first code on. Review covers the rest.

## 1. Layers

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

### Keep it small

- Add a port only for something outside our code: storage, player, clock, random. Add any other abstraction when a second real use exists.
- No plugin systems, unused options or code for features not in the design.
- A new runtime dependency needs a reason in the pull request.

## 2. Domain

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

## 3. Use cases

- One file, one action, named as a verb: `add-song.ts`, `open-vote.ts`.
- A use case is a function that receives its ports.
- Load only what is needed, check permission (hiding a button is not enough), apply the domain rule. Save and announce only real changes, and announce only after saving succeeds.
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

- TypeScript in strict mode. No written `any`, no `value!`, no `@ts-ignore`. **[auto]**
- Files `kebab-case`; types and page components `PascalCase`; other functions and values `camelCase`. No `I` prefix. **[auto]**
- Named exports only, except where a platform or tool needs a default, such as the Worker entry file. **[auto]**
- IDs have their own types, so a room ID cannot be passed as a person ID.
- Anything from outside, including `JSON.parse`, is `unknown` until validated where it enters: messages, `yt-dlp` output, saved data, environment.
- **One purpose each.** A file holds one thing; a function does one job. A class with its methods is one thing. Small types and functions stay beside the only code that uses them.
- Split when a part has its own purpose and a clear name, never just to get under a limit.
- Size is a backstop: 50 lines per function, 100 per page component, 300 per file, not counting blank lines. Tests are exempt. **[auto]** A rare exception needs a Biome suppression comment stating why.
- Nothing named `utils`, `helpers`, `manager` or `common`.
- Comments explain why, not what.

## 6. Tests

Test the core thoroughly, everything else lightly.

| Where | What to test |
|---|---|
| Domain | Every rule and every refusal, written before the code |
| Use cases | Main path, permission, repeated or late messages, using in-memory ports |
| Cloud | In Cloudflare's local runtime: unloading, reconnecting, Registry cases |
| Player | With stand-ins for `yt-dlp` and `mpv` |
| Pages | Main journeys only |
| Usage | The simulated party stays within the free plan budget |

- Every check in design section 10 is required when due. Real-account usage and the real speaker are checked outside `pnpm check`; record the results.
- First list all entities and what each is responsible for. Then, one at a time: list its rules, write its tests, build it.
- Name tests as the rule they prove: `refuses a sixth waiting song from the same person`.
- Test behaviour through public functions, not internals. No mocking of our own domain.
- A bug fix starts with a test that shows the bug.
- No coverage target. Automated tests never contact YouTube.

## 7. Cloudflare free plan

- Never reread a whole room for one small event.
- Nothing may keep a room or the registry awake between events. Use alarms, not timers.
- Never store or send playback position on a schedule.

## 8. Security

- No secrets in the repository. Never reuse keys from old commits.
- Turn links into validated video IDs where they enter. The player accepts only those IDs and search text.
- Never build a shell command from text. Pass arguments as a list, and never let input be read as a `yt-dlp` option.
- Do not log tokens, cookies or emails.

## 9. Git

- Branch from `dev` and merge back through a pull request.
- One purpose per commit, with a message like `feat: ...` or `fix: ...`. `pnpm check` passes before every pull request.
- `main` still holds the old app. Leave it alone until the first release is decided.

## 10. Tools

pnpm workspaces, TypeScript, Vitest for tests, Biome for formatting and lint, dependency-cruiser for layers. `pnpm check` runs them all.

## 11. Done means

- It does what the design says, and the section 6 checks that apply pass.
- The design is updated if behaviour changed, with the Product Owner's approval.
