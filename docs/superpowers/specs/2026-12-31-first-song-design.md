# First song on real Cloudflare: Design

**Date:** 2026-12-31
**Status:** Approved by the Product Owner on 2026-12-31, revised after Architecture Council review ([record](../council/2026-12-31-first-song-spec/summary.md))

Round 1 of build step 4 in the [room design](2026-12-28-shared-speaker-room-design.md#11-build-order). That design stays the only source of product behaviour. This document says what round 1 connects and how. Items marked **(call)** were chosen by the designer and may be changed at review.

## 1. Intent

The room rules exist and are tested, but nothing runs. The largest remaining risk is the connections between parts: Cloudflare, Google sign-in, Brave, `yt-dlp` and a real speaker. Round 1 joins them with the least that lets one person hear a song another person added.

**Done when** the Product Owner opens a room on the real address, a second person joins on a phone with mobile data, pastes a YouTube link, and hears it on the speaker. Someone at an office computer can join the same way from a link shared in chat.

Most listeners are expected to sit at office computers in one room, so the link matters more than the QR code. The early usage check in section 9 has also been run and its numbers recorded.

## 2. Scope

| In round 1 | Later |
|---|---|
| Google sign-in and sign-out | Warning inside chat apps' built-in browsers (round 2) |
| Pair a player with a code | Replace or unpair a player (round 2) |
| Start a room, copy its link, join by opening the link or typing the code, end the room | QR code (round 2) |
| Paste a link, confirm the song, add it | Search, remove, reorder (round 2) |
| See the current song, waiting songs and whether the speaker is offline | Activity log, votes, skip, pause, volume (round 2) |
| Play songs one after another | Auto queue, resuming mid-song after a restart, restarting a crashed browser (round 2) |
| Reconnect by itself after a lost connection, for pages and player | |
| Early usage check | Full five-hour party (round 3) |
| Player started by hand | Background service, installer, updates, sound output choice, big screen, approved page design (step 5) |

The room asks for auto picks whenever a song has been added. The round 1 player answers that it found none, and the room then goes quiet as the design allows. No rule is switched off.

After three failed songs a room pauses itself, and round 1 has no Resume button. The page says so, and the owner ends the room.

**Failure even if it works:** a third thing to deploy, product rules copied into an adapter or page, or a page that needs refreshing to be right.

## 3. Approaches

**Order of work.** The Product Owner chose one song end to end, then widening, over building part by part or measuring usage first. It finds problems between parts early, at the price of some rework.

**Rooms and the Registry on Cloudflare.** Today a use case can change both the Registry's record and a room's record by handing each store a function to run in one uninterrupted step. On Cloudflare these are separate objects, possibly on different machines, and such a function cannot cross between them safely.

| Approach | Trade-off |
|---|---|
| **A. Each object changes only itself and asks the other through a few named steps (chosen, call)** | Every room event runs inside its room, so messages leave in order. About seven core files change. |
| B. Read the other record, work on it remotely, save only if nothing changed meanwhile | Core stays as it is. Needs retries, copies of the open connections, and a second rule to stop old views overtaking new ones. |
| C. Put all rooms and the Registry in one object | Nothing crosses. Every room shares one queue and one failure, against the approved design. |

## 4. Parts

```text
Page ───────> Worker ──> Registry <──named steps──> Room (one per room)
Player ─────>   │                                     ^
                └── after sign-in and route checks ───┘
```

| Part | Does |
|---|---|
| `packages/protocol` | Every message, with its validation. Knows nothing of ours. |
| `apps/cloud` Worker | Sign-in, checking who is asking, passing requests to the right object, serving pages |
| `apps/cloud` Registry | One Durable Object. Pairing, starting, joining, routing players; holds waiting players' connections |
| `apps/cloud` Room | One Durable Object per room. Its record, log, alarm, pages and player connection |
| `apps/web` | Home and Room pages, plain and unstyled |
| `apps/player` | Connection to the cloud, `yt-dlp` boundary, browser boundary |

### Named steps between Registry and Room

- From Registry to Room: create it, check that it is live, let a person in, close it.
- From Room to Registry: release its place and code.

Only the Room deletes its data, after the Registry has confirmed the release. Closing is reported as done only when that has happened. The Registry deals with a reserved place whose room was never created, and still tells a missing room, an unpublished one and a published one apart.

Core gets these as ports and the use cases that cross use them: starting and settling a room, joining, routing a player, and closing. Exact shapes belong to the plan. The guarantees in [section 3 of the use cases specification](2026-12-29-use-cases-and-ports.md#3-shared-execution-contract) stay, including who remembers unfinished work. All existing fault tests must still pass, with the in-memory world running each step separately.

A Room step may call back to the Registry while the Registry waits for it, as closing does. Neither object may therefore block all other events while waiting for the other.

### Saving and sending

- A room's record is one stored row, the log one row per entry. Record, log and alarm must be stored together or not at all, and the Registry's record and alarm likewise. They are written with no waiting in between, which Cloudflare stores as one. Its documentation does not say so outright for an alarm together with SQL, so a failing write is tested for both objects.
- From loading the record until its messages are handed to the connections, a room handles one event at a time. This includes the first view a connecting page gets. Waiting for the Registry happens only after that. **This settles the ordering question from #46:** every view reaches a connection in the order it was made, so views need no number.
- An unknown room ID stores nothing.
- Each connection carries its own ID and verified identity in its Cloudflare attachment, so both survive the object being unloaded.
- When an object is loaded again, it compares its record with the connections that are really open and handles any missing one as a disconnect. A lost disconnect therefore cannot leave a speaker marked as online for good.

## 5. Identity

**People**
- Server-side Google sign-in, asking for `openid profile` only. State, nonce and PKCE are kept in a signed cookie that lasts 10 minutes.
- The ID token comes straight from Google over HTTPS. Check issuer, audience, expiry and nonce.
- Google does not promise a name. Someone without one appears as "Guest". **(call)**
- The session is a signed cookie holding account ID, name and picture. It lasts 30 days and page scripts cannot read it. **(call)** A live connection ends with the session it was opened with: the first message after expiry is refused and the connection closed. The page then drops its unanswered actions, as it does whenever a different person is signed in, so none is repeated under another name.
- Signing out removes the cookie, tells the other open tabs of that browser to close their connections, and drops their unanswered actions and remembered rooms. It does not affect other devices. A cookie copied out of the browser beforehand would work until it expires; the cloud keeps no list of sessions.
- After sign-in the person returns to the page they came from, only ever on our own site.
- Requests that change something, and page connections, are accepted only from our own address.
- Wrong codes are counted under a keyed hash of the account ID, so the Registry never stores a guest's ID.

**Players**
- On first run the player makes a random 32-byte secret and stores it readable only by its user. Its player ID is the SHA-256 of that secret. **(call)** The cloud has no player secret to store or leak.
- The secret travels only in a request header over HTTPS and is never logged. On its own it grants nothing: pairing does, and ending the pairing takes everything away at once.
- At most 50 unpaired players may wait at once; more are told to try later. **(call)**
- The player states its message version on connecting. If it is too old, it is refused with "update your player".

## 6. Connections

**Pages**
- Home joins with a code, which returns the room. The page then opens one live connection to it. Opening `/r/CODE` does the same.
- The browser remembers the room for a code, so reloading or opening the link again connects directly. The page joins again only if the room has ended or does not know the person. This saves two Durable Object requests on each page open, which the usage budget needs.
- The first connection after opening the page counts as a deliberate return. Later automatic ones do not.
- A page shows only answers to lookups it asked for, and gives up after 15 seconds by itself.
- Every deliberate action has a new ID. A page that reconnects repeats an unanswered action with the same ID.

**Player**
- There is one address to connect to. The Worker asks the Registry where the player belongs and connects it to its room or to the Registry. "Go to your room", "show a pairing code" and "room ended" all make the player connect again.
- On "room ended" the player first stops the music and forgets the play. It does the same whenever it learns on connecting that it belongs to no room or to a different one. While it is only disconnected, it keeps playing.
- After accepting a waiting player, the Registry checks its route once more, so a room started at that moment is not missed.
- The player's first message in a room says which play it holds and its state.
- It repeats "started", "ended" and "failed" until the room confirms them.
- It reports its position only when it is more than 2 seconds from where the room would expect it, never on a schedule. **(call)**
- When a pairing code expires, the player asks for a new one. The Registry runs no timer for it.

Both reconnect with growing, slightly random delays of 1 to 30 seconds. Keep-alive messages are answered by Cloudflare without waking the object. **(call)**

## 7. Player

- **Songs:** `yt-dlp` gives the details of one video ID. Arguments go as a list, after a marker that ends options. If the player has no `yt-dlp` of its own, it downloads the official release and checks its published checksum. Automatic updates come in round 2.
- **Sound:** the player serves one page on `127.0.0.1` and opens it in Brave with its own profile folder. The page holds YouTube's player, receives commands from the player program and reports back. The address contains a random part and the program checks the `Host` header, so other pages on the machine cannot control it.
- **Window:** Brave runs as an ordinary browser with a window, never headless or remotely controlled, because YouTube then stops every song within a minute. The window opens on a screen in memory (`Xvfb`), with or without a monitor, so nobody can minimise or close it. The page closes its own window when the player stops, or 10 seconds after the player has died.
- **Profile:** for the snap package of Brave, a folder under `~/snap/brave/common/`. If the player cannot use a separate profile, it refuses to start.
- **Commands:** it follows the highest number in the current connection to a room, leaves a play it already holds running, and never restarts one it finished. It obeys pause and volume from the start, although round 1 pages do not offer them.
- **Failures:** it sends one of a fixed set of plain reasons, such as "This song cannot be played outside YouTube". It never sends raw error text, because everyone in the room can read the reason.
- If Brave stops, the round 1 player says so and exits. Starting it again plays the current song from the position the room remembers, if that works; recovery is finished and tested in round 2.

## 8. Address, accounts and deploying

| What | Value |
|---|---|
| Address | `https://music-queue.somestuffs.workers.dev`, kept in one setting |
| Sign-in return address | the address plus `/auth/google/callback`; locally `http://localhost:8787/auth/google/callback` |
| Cloudflare account | the Product Owner's second account, through the Wrangler profile `music-queue`, with its account ID in the ignored file `apps/cloud/.env`, because the repository is public |
| Google client ID | `41890163747-bbn3hoikqmiqij672eso84vaf411pmjh.apps.googleusercontent.com`, in the project configuration; not secret |
| Google client secret, session key | Cloudflare secrets, typed in by the Product Owner. Locally in an ignored `.dev.vars` file. |

One command builds the pages and deploys everything in the cloud. Deploying needs the Product Owner's go-ahead.

**New dependencies (call):** Wrangler and Cloudflare's Vitest plugin for building and testing; Vite to build the pages; Preact, because phones download it and it is small; Valibot to validate messages in all three apps. The player uses Node's own tools where they are enough.

## 9. Checks

**Automated, in `pnpm check`**
- Core: existing tests, plus the named steps stopped at every point.
- Cloud, in Cloudflare's local runtime: unloading between any two events, a disconnect lost while unloaded, alarms, two owners after the last place, a room closing while the Registry waits, message order when a page connects during another event, a write that fails halfway.
- Sign-in with a stand-in for Google: wrong state, wrong nonce, expired token, wrong audience, and a return address on another site.
- Links: `youtube.com/watch`, `youtu.be` and `music.youtube.com/watch` work, a playlist part is ignored, playlist-only links and look-alike addresses are refused.
- Signing out in one of two tabs, and a session that expires while connected, followed by another person signing in.
- Player, with stand-ins for `yt-dlp` and the browser: music stops when the room ends, and when it ended while the player was away; repeated, late and out-of-order commands, and a video ID that looks like an option.
- One journey through the pages: sign in, join, paste, add.

**By hand:** the "done when" journey in section 1, with a restart of the player between songs. Record it in `docs/checks/`.

**Early usage check**
- Runs on a separate, temporary Worker in the same account, with its own session key, so scripted guests never get into the real app. It is deleted afterwards. **(call)**
- 20 scripted guests and a stand-in player for 30 minutes at the pace of the party in section 9 of the room design, using round 1 features only. Then a short run with 50 guests to measure the cost of one event.
- Record Worker requests, Durable Object requests, running time, rows read, rows written including alarms, and processor time per event, and scale to five hours.
- Measure a first opening and a repeated opening of the page separately. The projection uses one first opening per guest and repeated ones for the rest; also state the result if every opening were a first one.
- If any line would pass its budget, stop before round 2 and bring the numbers to the Product Owner. Passing does not prove the full budget: votes, search, log and auto picks are missing.

## 10. Proposed changes to approved documents

These are in the same branch and take effect only if the Product Owner approves them.

1. **Room design, section 11:** step 4 is done in three rounds.
2. **Room design, section 14:** a new accepted weakness, RC4. If the service stops at an unlucky moment while two starts overlap, an unreachable room can keep the owner's ID, name and picture for up to 4 hours before deleting itself.
3. **Architecture, use cases:** a room and the Registry each change only their own record, and ask the other through a named step.

## 11. Left to the builder

File layout inside the apps, message shapes, storage tables, port signatures, wording of messages, and how the test guests are scripted, within the constraints above.
