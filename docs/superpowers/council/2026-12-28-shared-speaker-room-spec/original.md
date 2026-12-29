# Shared-Speaker Music Room: Design

**Date:** 2026-12-28
**Status:** Draft, awaiting Product Owner approval

Items marked **(call)** were chosen by the designer, not requested or explicitly confirmed by the Product Owner. They may be changed at review. All numbers are starting values and live in one configuration place.

## 1. Intent

A group of people are in the same physical room. One of them owns a speaker and turns the music on. The others join, queue songs, and everybody listens together.

What ties people together is the room they are in, not the network they are on. A guest on mobile data is as welcome as one on the wifi.

This is a fresh start. The previous application (on `main` and tag `v1.2.0`) was many small parts that were hard to deploy, update and handle. It is not a source of requirements or architecture for this work.

## 2. Goals

- Anyone with a speaker can start their own room, without involving the operator of the service. Many rooms run at once, isolated from each other.
- A guest goes from scanning a QR code to adding a song with nothing to install.
- Music keeps going when nobody has time to pick songs.
- Hosting costs nothing: the first version must fit Cloudflare's free plan.
- The first version serves the Product Owner and people they know.
- Deploying and updating are each one step. There are exactly two things to ship: the cloud application and the player.
- Later features can be added without reworking the foundation.

## 3. Non-goals for the first version

- Public promotion to strangers. It needs its own design: an allowance per room, load testing, and a player that holds several songs ahead.
- Video playback. This is for listening.
- Priority tokens, chat, song history after a room ends.
- A mobile app, or player support for Windows and macOS.
- More than one speaker per room, or handing a room to another owner.
- Banning individual guests. The owner's remedy is to end the room and start a new one, which has a new code.
- Accounts other than Google.

## 4. Anti-goals

The project has failed, even if it works, if:

- it becomes another collection of parts that each need separate care;
- guests must install something;
- a small group can silence songs the room likes, or silent people make skipping impossible.

## 5. Approaches considered

### How sound is played

| Approach | Trade-off |
|---|---|
| **A. One background player (chosen)** | A small Linux program plays audio through `mpv`, with `yt-dlp` obtaining it. All screens are web pages. One playback path, light, identical with or without a monitor. Audio only, and against YouTube's terms. |
| B. Desktop app using YouTube's player, plus a separate headless path | Window mode follows YouTube's terms, but there are two playback paths to build and maintain, and headless still breaks the terms. |
| C. Desktop app on a virtual display when headless | One playback path within YouTube's terms, but heavy and awkward to run on a small machine. |

The Product Owner chose A because the product is for listening, not watching. **Accepted risk:** YouTube's terms do not permit playing its audio outside its own player. Breakage when YouTube changes is expected; the risk grows if the service is promoted widely.

### Where the logic runs

- **Cloudflare Workers with Durable Objects (chosen).** Free, no server to maintain, and one object per room matches the product.
- Home server behind a proxy or tunnel. Free of search limits, but it is a machine to look after.
- Other free hosts. They sleep, shrink or reclaim resources, and cloud addresses are often blocked by YouTube.

`yt-dlp` cannot run on Cloudflare. It runs in the owner's player, on the owner's home connection, and serves the whole room.

## 6. System overview

```text
Guest phone  ──┐
Owner phone  ──┼── web pages ──> Cloudflare Worker ──> Room (one per room)
Big screen   ──┘                                          ^
                                                          | live connection
                                       Player on owner's Linux machine
                                         ├─ yt-dlp: search, links, similar songs
                                         └─ mpv: sound to the speaker
```

- **Room** is the single authority for members, queue, votes, activity log and settings.
- **Player** is the authority only for what is physically sounding: started, position, paused, ended, failed. It holds no queue rules.
- **Web pages** show room state and send requests. They hold no rules.

## 7. Behaviour

### 7.1 Identity

- Everyone signs in with Google. The Google account ID (`sub`) is the person's identity. Songs, votes and log entries belong to it, so someone who leaves and returns, even on another device, is the same person.
- Store only account ID, display name and picture. Do not store email. **(call)**
- There is no user database. A signed session cookie carries the identity; each room keeps its own members. **(call)**
- Google refuses sign-in inside the built-in browsers of chat apps. The page must detect this and tell the guest to open the link in their normal browser.

### 7.2 Speaker setup

1. The owner installs the player on Linux. On first run it shows a short pairing code in the terminal and its log.
2. The owner signs in on the site and enters that code. The player is now tied to their account and remembers this across restarts.
3. A pairing code works once and expires after 10 minutes. **(call)**

An account can have one paired player in the first version; pairing a new one replaces the old, after confirmation. **(call)**

### 7.3 Starting, joining and ending a room

- The player stays connected while idle. The owner taps **Start room** on the site and the player joins it. This lets a headless machine stay on permanently without a room being open permanently. **(call)**
- One open room per owner. **(call)**
- At most 20 rooms are open at once across the service. Beyond that, Start room explains that the service is full.
- If the player is offline, Start room says so and does not create a room.
- Each room has a short code and a QR code containing the join link with that code. The code is the same for every guest; it identifies the room, never a person.
- Codes are random, avoid look-alike characters, and are long enough that guessing is impractical. Failed join attempts are rate limited. **(call)**
- Guest flow: scan, sign in with Google, in the room.
- The owner can end the room at any time.
- If the player disconnects, the room survives for 4 hours so it can return, then ends.
- A room with no human activity for 12 hours ends, even if the player is connected. **(call)**
- Ending a room deletes all its data.

### 7.4 Permissions

| Action | Guest | Owner |
|---|---|---|
| Search, add songs | Yes | Yes |
| Remove a waiting song | Own only | Any |
| Skip the playing song directly | Own only **(call)** | Any |
| Start a skip vote, vote | Yes | No, the owner can skip directly |
| Reorder, pause, resume, volume | No | Yes |
| Turn auto queue on or off | No | Yes |
| End room | No | Yes |

The room enforces these. Hiding a button is not enforcement.

### 7.5 Adding songs

- Guests search inside the page or paste a YouTube or YouTube Music link.
- The room passes the request to the player, which runs `yt-dlp` and returns results. Only the person who asked sees them.
- A request without an answer after 15 seconds fails with a clear message. **(call)**
- If the player is offline, searching is unavailable and the page says why.
- Each person, including the owner, can have at most **5 songs waiting**. The sixth is refused with "You have 5 waiting. A slot opens when one plays." The playing song does not count.
- People's songs play in the order added, unless the owner reorders them.
- A song already waiting is refused as a duplicate. Live streams are refused. There is no length limit on songs people add. **(call)**
- A playlist link adds only the single song it points at. **(call)**

### 7.6 Auto queue

- On by default. The owner can turn it off.
- When no song added by a person is waiting, the room prepares one auto pick, shown as next and labelled as automatic.
- Picks come from YouTube mixes based on what the room has played. Seeds are recent songs added by people that were not skipped, rotating among them so one song does not dominate. **(call)**
- With no usable person-added song yet, nothing is picked; the room invites people to add the first song. **(call)**
- Never pick a song played in the last 50, or one skipped in this room. Avoid live streams and anything over 10 minutes. **(call)**
- A waiting auto pick always gives way when a person adds a song. An auto song already playing is not interrupted.
- After 3 hours without any human activity, auto queue pauses, so a headless player does not play to an empty room all night. Any activity resumes it. **(call)**
- If picking fails, the room goes quiet until someone adds a song. Nothing else is affected.

"Human activity" means a person opening or returning to the page, or doing anything on it. A page left open is not activity. **(call)**

### 7.7 Skip vote

Purpose: skip a song when most people who care do not like it.

1. A guest taps **Skip this**. This opens a **30-second** vote and counts as their skip vote.
2. Every open page shows **Skip** or **Keep**. The big screen shows the vote prominently with a countdown.
3. Each guest has one vote and may change it until the vote closes. The guest who added the song votes like anyone else.
4. When time runs out, the song is skipped if both are true:
   - skip votes outnumber keep votes;
   - skip votes are at least one fifth, rounded up, of guests seen in the last hour, and never fewer than 2.
5. The vote closes early, as a skip, when more than half of guests seen in the last hour have voted skip, subject to the same minimum of 2.
6. If the vote fails, that play of the song cannot be voted on again.

Further rules:

- A tie keeps the song.
- The guest count is fixed when the vote opens, and raised if more guests vote or arrive during it. **(call)**
- The owner is not counted as a guest.
- A guest can open one vote every 5 minutes.
- Only one vote runs at a time. If the song ends or is skipped directly, the vote is cancelled and has no effect on the next song. **(call)**
- With fewer than 2 guests a vote cannot pass, so the button is replaced by a note to ask the owner. **(call)**
- Auto songs follow the same rules.

"Seen" means connected at any time in the last hour. **(call)**

### 7.8 Activity log

Visible to everyone in the room, live, newest first. It lasts as long as the room and keeps the latest 500 entries. **(call)**

It records: people joining for the first time; songs added, removed, reordered; songs started; pauses and resumes; direct skips and who did them; votes opened and their result with totals; auto picks; auto queue switched on, off or paused; songs that failed; player disconnected and returned.

Totals are shown, but not who voted which way, so people vote honestly. **(call)**

### 7.9 When things go wrong

| Situation | Behaviour |
|---|---|
| Owner's internet drops | The player keeps playing what it can of the current song. The room shows "speaker offline". On reconnect the player reports its real state and the room continues from there. |
| Player restarts mid-song | The room resumes the same song from its last known position. **(call)** |
| Song cannot be played | Skipped automatically, with the reason in the log. After 3 failures in a row, playback stops and the owner is told, because `yt-dlp` is probably broken. **(call)** |
| `yt-dlp` breaks | The player tries updating it, then retries once. **(call)** |
| Guest loses connection | The page reconnects by itself and reloads full room state. |
| Free daily limit reached | Every room stops after its current song until 00:00 UTC. Pages say so where they still can. No charge occurs. Accepted for the first version. |

A repeated, late or out-of-order message must never skip two songs or act on the wrong one. Every playback command and report names the specific play it refers to.

## 8. Screens

- **Home:** sign in, enter a room code, start a room, pair a player.
- **Room (phone first):** current song, next songs with who added each, search and add, skip vote, activity log. The owner sees extra controls on the same page.
- **Big screen:** for a TV or laptop. QR and code, current song, next few songs, active vote with countdown. Read-only.

With a monitor attached, the player can open the big screen in the default browser. In headless mode it opens nothing; everything else is identical. The big screen opens from the owner's signed-in browser, or from the player through a view-only link for that room. **(call)**

Visual style has not been discussed. Mockups of the Room and Big screen pages need Product Owner approval before build step 3. Step 2 may use a plain, unstyled Room page, which the approved design then replaces. **(call)**

## 9. Architecture constraints

- **TypeScript throughout, one repository (call,** stated with the chosen approach**).**
- **Two deliverables only.** The cloud application, which includes the web pages, and the player.
- **One shared definition of every message** between room, pages and player, validated on receipt.
- **Room rules are plain code, separate from Cloudflare.** Ordering, limits, voting and auto-queue decisions can be tested without a network or a clock. Ordering sits in one place, because taking turns may replace "order added" later.
- **`yt-dlp` and `mpv` each sit behind one small boundary** in the player, so a replacement touches one place.
- **Later features** are added as new rules and new messages. Do not build plugin systems, unused hooks or settings for features that do not exist.

### Cloudflare free plan

Checked 2026-12-28: 100,000 requests a day; 13,000 GB-s of object running time a day; 100,000 stored rows written a day; 5 million stored rows read a day; 5 GB storage; 10 ms CPU per Worker request. Incoming live messages count at 20 to 1.

Consequences:

- Use SQLite-backed Durable Objects with hibernating WebSockets, so quiet rooms cost nothing.
- Use alarms, not running timers, for vote deadlines and room expiry.
- Do not send or store playback position every second. Pages calculate progress from a start time.
- Room state must survive the object being unloaded at any moment.
- **Never reread the whole room on every event.** Keep live state compact. Read the activity log only when someone opens the page, and only its latest 50 entries, with older ones on request.
- **Rooms must be able to sleep.** Nothing may hold the object awake between events, including a pending search.

**Usage budget:** a party of 20 guests for 5 hours may use at most 5% of any daily limit.

Estimated rooms per day, from an assumption-based model and not a measurement:

| Room | Following the rules above | Ignoring them |
|---|---|---|
| 6 guests, 3 hours | about 110 | about 9 |
| 20 guests, 5 hours | about 30 | about 2 |
| 50 guests, 8 hours | about 8 | under 1 |

Model assumptions: 4-minute songs; each guest opens the page every 10 minutes in the small room and every 5 in the others; one vote per 5 songs with half the guests voting; 14 rows written per song; 30 rows read per event plus 50 per page open.

### Player

- Linux x86_64 and arm64, so it runs on a small board such as a Raspberry Pi. **(call)**
- Runs as a background service that starts with the machine, and can also be run directly.
- `mpv` comes from the system's packages. The player manages its own `yt-dlp` and the JavaScript runtime `yt-dlp` now requires. **(call)**
- `yt-dlp` updates itself daily and after a playback failure. The player itself updates with one command. **(call)**
- If the player is too old for the cloud application, the owner sees "update your player" rather than strange failures.
- The owner can choose the sound output.

### Security

- Verify Google sign-in on the server, and check membership and permission on every request.
- The player accepts only valid YouTube video IDs and search text, and never passes either through a shell or lets it be read as a `yt-dlp` option.
- Player credentials belong to one owner, can be revoked, and are stored readable only by the service's user.
- Limit search rate per guest.
- Commit no secrets. Credentials and keys from this repository's history are retired and must not be reused.

## 10. Testing

- Room rules: thorough automated tests, especially vote arithmetic, the 5-song limit, ordering, and auto picks giving way.
- Room: tests against Cloudflare's local runtime, including reconnects, unloading, and duplicate or late messages.
- Usage: an automated simulation of the 20-guest, 5-hour party that fails when it exceeds the usage budget. It counts requests and stored rows read and written, and checks that the room can sleep.
- Player: tests with stand-ins for `yt-dlp` and `mpv`.
- One manual check with real YouTube and a real speaker before each player release. Automated tests must not depend on YouTube.

## 11. Suggested build order

1. Prove `yt-dlp` and `mpv` on a real Linux machine: search, read a mix, play a song, with no screen. This is the largest unknown and has not been tested yet.
2. Thinnest complete path: sign in, pair, start room, join, add a pasted link, hear it. Then run the simulated party, limited to the features that exist, on the real Cloudflare account and compare the dashboard's usage with the estimates above. Repeat after step 5.
3. Search, limits, removal, owner controls, activity log.
4. Auto queue.
5. Skip vote.
6. Big screen, installer, update path.

## 12. Left to the builder

Libraries and web framework, repository layout, message format, storage tables, code lengths, installer format, reconnect timing, and wording of messages, within the constraints above.

## 13. Needed from the Product Owner

- A free Cloudflare account.
- A Google sign-in client for the site's address.
- A Linux machine with a speaker for step 1.
