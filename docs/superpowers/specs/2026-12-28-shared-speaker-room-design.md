# Shared-Speaker Music Room: Design

**Date:** 2026-12-28
**Status:** Approved by the Product Owner on 2026-12-28, after Architecture Council review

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
| **A. YouTube's own embedded player, in an ordinary browser window (chosen)** | A small Linux program opens a page in Brave that plays each song. One playback path, identical with or without a monitor. Songs start in about a second. Heavier than an audio player, ads are possible, and some songs refuse to play outside YouTube. |
| B. `mpv` playing audio obtained by `yt-dlp` | Light and free of ads, but breaks whenever YouTube changes, and against YouTube's terms. YouTube makes each link wait about 5 seconds, so songs must be prepared ahead. |
| C. Desktop app using YouTube's player, plus a separate headless path | Two playback paths to build and maintain. |

The Product Owner first chose B, then switched to A on 2026-12-28 after a test on a real machine: A played 15 of 15 songs, each starting within about a second; B was refused on most first tries and otherwise needed 8 to 10 seconds. See `docs/checks/2026-12-28-playback.md`. B stays the fallback if a browser proves too heavy for small machines.

The Product Owner chose Brave as the browser on 2026-12-28, hoping for fewer advertisements. It played the same 15 songs. Whether it stops YouTube's advertisements is not proven yet. Chrome or Chromium can be used instead through one setting, because YouTube works against ad blockers and may at times refuse to play in Brave. **(call)**

`yt-dlp` still does search, mixes and song details, but never plays anything.

Brave always runs as an ordinary browser with a window. Tested on 2026-12-31: in a headless or remotely controlled browser YouTube stops every song within a minute. The window opens on a screen that exists only in memory (`Xvfb`), with or without a monitor, because on a monitor a minimised window can stop the music. The Product Owner chose both on 2026-12-31. See `docs/checks/2026-12-31-song-length.md`.

**Accepted risk:** YouTube's terms are understood to expect its player to be visible, which it is not, and not to allow blocking its advertisements, which Brave tries to do. YouTube limits headless and controlled browsers on purpose, and may come to limit a browser on a screen in memory too. The risk grows if the service is promoted widely.

### Where the logic runs

- **Cloudflare Workers with Durable Objects (chosen).** Free, no server to maintain, and one object per room matches the product.
- Home server behind a proxy or tunnel. Free of search limits, but it is a machine to look after.
- Other free hosts. They sleep, shrink or reclaim resources, and cloud addresses are often blocked by YouTube.

`yt-dlp` cannot run on Cloudflare. It runs in the owner's player, on the owner's home connection, and serves the whole room.

## 6. System overview

```text
Guest phone  ──┐
Owner phone  ──┼── web pages ──> Cloudflare Worker ──> Room (one per room)
Big screen   ──┘                              │           ^
                                              │           | live connection, room open
                                              v           |
                                          Registry <── Player on owner's Linux machine
                                          (just one)  live connection, no room open
                                                       ├─ yt-dlp: search, links, similar songs
                                                       └─ Brave: YouTube's player, sound to the speaker
```

- **Room** is the single authority for members, queue, votes, activity log and settings.
- **Registry** is the single authority for what exists outside any one room: which players belong to which account and what they are called, which rooms are open, and which code leads to which room. It is one more Durable Object inside the same cloud application, not a separate deployment. It knows nothing about songs, members or votes, and an open room keeps playing without consulting it. **(call)**
- **Player** is the authority only for what is physically sounding: started, position, paused, ended, failed. It holds no queue rules.
- **Web pages** show room state and send requests. They hold no rules.

## 7. Behaviour

### 7.1 Identity

- Everyone signs in with Google. The Google account ID (`sub`) is the person's identity. Songs, votes and log entries belong to it, so someone who leaves and returns, even on another device, is the same person.
- Store only account ID, display name and picture. Do not store email. **(call)**
- There is no user database. A signed session cookie carries the identity; each room keeps its own members. The Registry stores an account ID only for someone who has paired a player or has a room open. **(call)**
- The names and pictures of a room's people, with its songs and its activity, stay until the room is gone (7.3): at most 30 days after it was last used. The clock is the room's, not each person's. The page that asks people to sign in says so. **(call)**
- Google refuses sign-in inside the built-in browsers of chat apps. The page must detect this and tell the guest to open the link in their normal browser.

### 7.2 Speaker setup

1. The owner installs the player on Linux with the line that the Home page shows. On a player that is not paired yet, the installer ends with a short pairing code, and `mueue status` shows it again.
2. The owner signs in on the site and enters that code. The player is now tied to their account and remembers this across restarts.
3. A pairing code works once and expires after 10 minutes. A player that is still unpaired then shows a new one. **(call)**
4. Pairing codes are random and long enough that guessing is impractical within those 10 minutes. Only a signed-in person can enter one, and failed attempts are rate limited. **(call)**

An account can have several paired players, up to 10 **(call)**, for example one at the office and one at home. Each stays paired until its owner unpairs it, so changing place needs no new pairing. Pairing another one ends nothing. Decided by the Product Owner on 2027-01-02.

**Each player can have a name** that says where it stands, such as "IT" or "Living room". Its rooms show that name to everyone in them.

- Only the owner gives and changes it, at any time, also while its room is open. A player that moves to another place only needs another name.
- It is one line of up to 40 characters. It may be left out, and two players may have the same name. **(call)**
- It is a label. People still join with the room's code or link, and someone who has not joined does not see the name. **(call)**

The owner can unpair a player, after confirmation. Its room is then gone, open or sleeping, and the confirmation says so. Its name is forgotten, its credentials stop working at once, and it goes back to showing a pairing code. Whoever pairs it next gives it a name of their own. **(call)**

### 7.3 Starting, joining and ending a room

**A room is open, sleeping or gone.** Each player has at most one. Decided by the Product Owner on 2027-01-02. Why, and what holds if a step stops halfway, is in the [sleeping rooms design](2027-01-02-sleeping-rooms-design.md).

| | Open | Sleeping | Gone |
|---|---|---|---|
| Holds one of the 20 places | Yes | No | No |
| Code, link and QR code | Let people in | Kept, and let nobody new in | Lead nowhere |
| Songs, activity, people and settings | In use | Kept | Deleted |
| Its player | Plays | Waits | Waits |

- The player stays connected while idle. The owner chooses a player on the site and starts it, and that player joins the new room. This lets a headless machine stay on permanently without a room being open permanently. **(call)**
- A player that starts up or reconnects asks the Registry where to go: to its room if that is open, otherwise it waits there. It uses one of the two connections at a time. **(call)**
- One open room per owner, so only one of their players is given songs at a time. Starting the player whose room is already open leads to that room. **(call)**
- Starting another player puts the open room to sleep first, after confirmation. Both stay paired and keep their names. **(call)**
  - On confirmation the room is checked again: it must still be open as it was when the owner was asked, and the chosen player must be connected. Otherwise nothing changes.
  - If the other room then cannot start, the first one stays asleep. The owner is told both and can start again.
  - A player that was offline when its room fell asleep may finish its current song, as in a room that has ended.
- A player without a sleeping room gets a new one, empty and with a new code. A player with one wakes it.
- At most 20 rooms are open at once across the service. Beyond that, Start room explains that the service is full.
- There is no waiting list for a full service; the owner tries again later, and it works as soon as another room has ended or fallen asleep. **(call)**
- If the player is offline, Start room says so and does not create a room. If the player drops out just as the room opens, the room is treated like any other with its speaker offline.
- If starting a room fails, the owner is told and can simply tap again. A failed start, or a room that is asleep or has ended, must never keep holding one of the 20 places or the owner's one open room. A failed start and a room that has ended keep no code either.
- Each room has a short code and a QR code containing the join link with that code. The code is the same for every guest; it identifies the room, never a person.
- Codes are random, avoid look-alike characters, and are long enough that guessing is impractical. Failed join attempts are rate limited. A code that is wrong and one whose room has ended give the same message. **(call)**
- Guest flow: scan, sign in with Google, in the room.
- **A room falls asleep** after 3 days without human activity, even if the player is connected, or after 3 days without its player.
- **While it sleeps** nobody can change the music, and nobody new can join. A running vote, searches and their results are dropped. Opening its page is not use.
- **Its owner wakes it,** from Home or from its page. Like any start, this needs its player connected and a free place; otherwise it sleeps on and loses nothing.
  - The song that was playing goes on from where it stopped, also if someone had paused it. Then the queue follows. **(call)**
  - Waking counts as activity, so the 3 days begin again.
- **A room is gone** 30 days after its last use, when its owner ends it, open or sleeping, or when its player is unpaired. Last use is the last time someone did something in it while it was open. Ending is also how an owner gets a new link.
- Ending a room takes effect at once, also while it sleeps: it deletes all the room's data and frees its place and its code. A connected player stops the music immediately and returns to waiting. A player that is offline cannot be told, so it may finish the current song, but it plays nothing after that; when it reconnects it stops, drops the old room and returns to waiting. Ending a room does not remove the pairing.

### 7.4 Permissions

| Action | Guest | Owner |
|---|---|---|
| Search, add songs | Yes | Yes |
| Remove a waiting song | Own only | Any |
| Skip the playing song directly | No, start a skip vote | Any |
| Start a skip vote, vote | Yes | No, the owner can skip directly |
| Reorder, pause, resume, volume | No | Yes |
| Turn auto queue on or off | No | Yes |
| Name the player | No | Yes |
| End room | No | Yes |

The room enforces these. Hiding a button is not enforcement.

### 7.5 Adding songs

- Guests search inside the page or paste a YouTube or YouTube Music link.
- The room passes the request to the player, which runs `yt-dlp` and returns results. Only the person who asked sees them. The answer, or its failure, goes to every page that person has open, so a page that reconnected by itself still gets it. A page shows only what it asked for.
- A request without an answer after 15 seconds fails with a clear message. **(call)**
- If the player is offline, searching is unavailable and the page says why.
- Each person, including the owner, can make at most 10 searches and link requests together in any 60 seconds in a room, however many pages they have open.
- A pasted link shows its song first; the person then adds it.
- A search is at most 200 characters. Its results leave out channels, playlists and live streams, which cannot be added. If nothing is left, the page says that live streams are left out. **(call)**
- A search shows at most 10 results. A person can add only from the newest search they made that was answered, for 10 minutes. An older search answered later is still shown but does not replace it.
- Each person, including the owner, can have at most **5 songs waiting**. The sixth is refused with "You have 5 waiting. A slot opens when one plays." The current song does not count (see 7.10). Without a free slot a person cannot search or look up a link either.
- People's songs play in the order added, unless the owner reorders them.
- A song already waiting is refused as a duplicate, unless it is only waiting as an auto pick, which the person's song then replaces. Live streams are refused. There is no length limit on songs people add. **(call)**
- A playlist link adds only the single song it points at. **(call)**

### 7.6 Auto queue

- On by default. The owner can turn it off.
- When no song added by a person is waiting, the room chooses one auto pick, shown as next and labelled as automatic.
- Picks come from YouTube mixes based on what the room has played. Seeds are recent songs added by people that were not skipped, rotating among them so one song does not dominate. **(call)**
- With no usable person-added song yet, nothing is picked; the room invites people to add the first song. **(call)**
- Never pick a song played in the last 50, or one skipped in this room. Avoid live streams and anything over 10 minutes. **(call)**
- A waiting auto pick always gives way when a person adds a song. An auto song already playing is not interrupted. A pick that arrives after a person has added a song is discarded.
- After 3 hours without any human activity, auto queue pauses, so a headless player does not play to an empty room all night. Any activity resumes it. **(call)**
- A request for similar songs without an answer after 15 seconds counts as failed picking.
- If picking fails for one seed, the room tries the next, each seed once. If all fail, it goes quiet until someone adds a song. Nothing else is affected. Changed by the Product Owner on 2027-01-01, because one video without similar songs had silenced a room whose other songs had plenty.
- An answer, or the lack of one, that comes while auto queue is off or resting, or while the speaker is away, is not a failure: the room asks again afterwards. **(call)**
- When the speaker comes back, every seed may be tried again, so the music goes on by itself. Added by the Product Owner on 2027-01-01.

"Human activity" means a person opening or returning to the page, or doing anything on it. A page left open is not activity. **(call)**

### 7.7 Skip vote

Purpose: skip a song when most people who care do not like it.

1. A guest taps **Vote to skip**. This opens a **30-second** vote and counts as their skip vote.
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
- Only one vote runs at a time. If the song ends, fails or is skipped by the owner, the vote is cancelled and has no effect on the next song. **(call)**
- With fewer than 2 guests a vote cannot pass, so it cannot be started, and the page says to ask the owner. **(call)**
- Auto songs follow the same rules.

"Seen" means connected at any time in the last hour. **(call)**

### 7.8 Activity log

Visible to everyone in the room, live, shown as a chat with the newest at the bottom. It lasts as long as the room and keeps the latest 500 entries. **(call)**

It records: people joining for the first time; songs added, removed, reordered; songs started; pauses and resumes; direct skips and who did them; votes opened and their result with totals; auto picks; auto queue switched on, off or paused; songs that failed; playback paused after repeated failures; player disconnected and returned; the room woken and by whom. Falling asleep is not recorded.

Totals are shown, but not who voted which way, so people vote honestly. **(call)**

### 7.9 When things go wrong

| Situation | Behaviour |
|---|---|
| Owner's internet drops | The player keeps playing what it can of the current song. The room shows "speaker offline". On reconnect the player reports its real state and the room continues from there. |
| Player restarts mid-song | The room resumes the same song from its last known position. **(call)** |
| Song cannot be played | Skipped automatically, with the reason in the log. After 3 failures in a row the room pauses itself, because something is probably wrong with the player. Everyone sees why, and the owner is told to check the player. **(call)** |
| Room paused itself after failures | Waiting songs are kept and people can still add more. It stays paused until the owner taps **Resume**, which starts the next song. The failure count returns to zero on Resume and whenever a song starts successfully. If the room sleeps meanwhile, it is still paused when it wakes, and still says why. **(call)** |
| `yt-dlp` breaks | The player tries updating it, then retries once. Meanwhile search and auto queue fail, but songs already waiting still play. **(call)** |
| The browser crashes or stops responding | The player restarts it and plays the same song again from its last known position. **(call)** |
| Guest loses connection | The page reconnects by itself and reloads full room state. |
| Free daily limit reached | Every room stops after its current song until 00:00 UTC. Pages say so where they still can. No charge occurs. Accepted for the first version. |

A repeated, late or out-of-order message must never skip two songs or act on the wrong one. Every playback command and report names the specific play it refers to.

### 7.10 From waiting to playing

There is one deciding moment: when the room tells the player to play a song. **(call)**

- At that moment the song stops waiting and becomes the current song. If a person added it, their slot opens. Pages show it as "starting" until the player confirms sound, then as playing.
- There is only ever one current song. The room chooses the next one only when the current one has ended, failed or been skipped, and the room is not paused.
- Until that moment, an auto pick gives way to any song a person adds. After it, the auto pick counts as already playing and is not interrupted.
- A starting song can be skipped like a playing one. It never goes back to waiting.
- Each play ends once. A late or repeated report about an earlier play changes nothing and never uses up another song.
- The player must answer every play request with started or failed within 60 seconds, including any browser restart. An advertisement before the song counts as started. **(call)**
- The player does not load the next song ahead of time, so there is a short silence between songs, about a second in the first test. **(call)**

## 8. Screens

- **Home:** sign in, enter a room code, pair and name players, start a room on one of them or wake the one it has.
- **Room (laptop first, phones fully supported):** current song, next songs with who added each, search and add, skip vote, activity log. The owner sees extra controls on the same page. While the room sleeps, one panel takes the place of all this: how many songs are kept and until when, and for the owner **Wake room** and **End room**.
- **Big screen:** for a TV or laptop. QR and code, current song, next few songs, active vote with countdown, and whether the music is paused or the speaker is offline. Read-only.

With a monitor attached, the player shows the big screen in its own browser window, with YouTube's player visible on it. Until the big screen is built, the player's window is always on a screen in memory; step 6 decides how it moves to a monitor without the music depending on that window. The big screen opens from the owner's signed-in browser, or from the player through a view-only link for that room. **(call)**

The look, layout and mockups of all three pages are in the [page design](2026-12-31-page-design.md). The first song in step 4 uses plain pages, which that design then replaces.

## 9. Architecture constraints

- **TypeScript throughout, one repository (call,** stated with the chosen approach**).**
- **Two deliverables only.** The cloud application, which includes the web pages, and the player.
- **One shared definition of every message** between room, pages and player, validated on receipt.
- **Room rules are plain code, separate from Cloudflare.** Ordering, limits, voting and auto-queue decisions can be tested without a network or a clock. Ordering sits in one place, because taking turns may replace "order added" later.
- **`yt-dlp` and the browser each sit behind one small boundary** in the player, so a replacement touches one place.
- **Later features** are added as new rules and new messages. Do not build plugin systems, unused hooks or settings for features that do not exist.

### Cloudflare free plan

Checked 2026-12-28: 100,000 requests a day; 13,000 GB-s of object running time a day; 100,000 stored rows written a day; 5 million stored rows read a day; 5 GB storage; 10 ms CPU per Worker request. Incoming live messages count at 20 to 1.

Consequences:

- Use SQLite-backed Durable Objects with hibernating WebSockets, so quiet rooms cost nothing.
- Use alarms, not running timers, for vote deadlines and room expiry.
- Do not send or store playback position every second. Pages calculate progress from a start time.
- Room and Registry state must survive the object being unloaded at any moment.
- **A room's live state is one small record,** loaded and saved together. Never read the activity log, or one row per person or song, for a small event. Read the log only when someone opens the page, and only its latest 50 entries, with older ones on request.
- **Rooms and the Registry must be able to sleep.** Nothing may hold either object awake between events, including a pending search or an idle player's connection.

**Usage budget:** a party of 20 guests for 5 hours may use at most 5% of any daily limit. That party's share of Registry work counts towards it.

| Daily resource | Most one such party may use |
|---|---|
| Worker requests | 5,000 |
| Durable Object requests, as billed (live messages at 20 to 1) | 5,000 |
| Durable Object running time | 650 GB-s |
| Stored rows read | 250,000 |
| Stored rows written | 5,000 |

The party used for checking has 20 guests for 5 hours and: **(call)**

- 75 songs of 4 minutes, 50 added by people and 25 auto picks;
- two searches for each song added by a person;
- each guest opening the page every 5 minutes;
- 15 skip votes, with half the guests voting in each;
- 20 owner actions, such as pause, reorder or remove;
- the player losing its connection and returning 5 times.

Players that wait without a room are counted separately: 20 of them connected all day may together use at most 5% of any daily limit. **(call)**

The 20-room cap does not guarantee the allowance lasts. Twenty parties of this size in one day would use all of it even at budget; smaller rooms use less.

Estimated rooms per day, from an assumption-based model and not a measurement:

| Room | Following the rules above | Ignoring them |
|---|---|---|
| 6 guests, 3 hours | about 110 | about 9 |
| 20 guests, 5 hours | about 30 | about 2 |
| 50 guests, 8 hours | about 8 | under 1 |

Model assumptions: 4-minute songs; each guest opens the page every 10 minutes in the small room and every 5 in the others; one vote per 5 songs with half the guests voting; 14 rows written per song; 30 rows read per event plus 50 per page open. The model states nothing about searches, auto picks, the player's connection or the Registry, so these figures remain a guess until measured.

### Player

- Linux x86_64 and arm64, so it runs on a small board such as a Raspberry Pi. **(call)**
- Runs as a background service that starts with the machine, and can also be run directly.
- Brave is installed separately; the player uses the one it finds, or Chrome or Chromium if the owner sets that. The player starts it with its own separate profile, never the owner's. The snap package of Brave cannot use hidden folders and then falls back to the owner's profile, so the player must use a folder Brave can write to and refuse to start otherwise. **(call)**
- The machine also needs the package `xvfb`. Without it the player says so and stops.
- The player manages its own `yt-dlp`. Search, mixes and song details work without the JavaScript runtime `yt-dlp` needs for playback, so none is included; `yt-dlp` warns that this may change. **(call)**
- `yt-dlp` updates itself daily and after a failed search or mix. The player itself updates with one command. **(call)**
- A player that is too old for the cloud application stops, and `mueue status` says to update it. The words "update your player" on the pages come with the first change of the message version.
- The owner can choose the sound output.

### Security

- Verify Google sign-in on the server, and check membership and permission on every request.
- The player accepts only valid YouTube video IDs and search text, and never passes either through a shell or lets it be read as a `yt-dlp` option.
- Player credentials belong to one owner, can be revoked, and are stored readable only by the service's user.
- Limit search rate per guest.
- Commit no secrets. Credentials and keys from this repository's history are retired and must not be reused.

## 10. Testing

- Room rules: thorough automated tests, especially vote arithmetic, the 5-song limit, ordering, auto picks giving way, the move from waiting to playing, and pausing and resuming after failures.
- Room: tests against Cloudflare's local runtime, including reconnects, unloading, and duplicate or late messages.
- Registry: tests that two owners cannot take the last place, that a failed start or an ended room frees its place and code, that a room can be started once a place is free, that an unpaired player is shut out, that one owner's players never end up in each other's room, and that pairing and join attempts are limited.
- Usage, automated: a simulation of the party in section 9 that fails when it exceeds the budget for either kind of request or for stored rows read or written. It also checks that the Room and the Registry can sleep between events. It does not prove running time.
- Usage, measured: the same party run at real speed on the real Cloudflare account, with scripted guests and a stand-in player, comparing all five budget lines, including running time, with what Cloudflare reports. Idle players are measured the same way. **(call)**
- Player: tests with stand-ins for `yt-dlp` and the browser.
- One manual check with real YouTube and a real speaker before each player release. Automated tests must not depend on YouTube.

## 11. Build order

Core first, as the Product Owner asked. The rules for code and tests are in `docs/ARCHITECTURE.md`, `docs/CONVENTIONS.md` and `docs/TESTING.md`.

1. **Hand check, no app code.** Prove search, mixes and playback on a real Linux machine with no screen, and measure the silence between songs. Done on 2026-12-28: `docs/checks/2026-12-28-playback.md`.
2. **Domain.** Set up the project and its automatic checks. List all entities and what each is responsible for, then test and build them one at a time.
3. **Use cases**, with in-memory stand-ins for everything outside.
4. **Cloud, player and a plain page.** Connect everything until a song added on a phone is heard on the speaker. Then run the simulated party on the real Cloudflare account and compare its usage with the budget and estimates above. This decides whether the usage budget is met.
   It is done in rounds: the [first song](2026-12-31-first-song-design.md) end to end; the [new look](2026-12-31-page-design.md) for what works by then; the early usage check; every remaining room feature, each with its finished screen, and recovery; then the simulated party.
5. **Installer and update path**, as early as possible: right after the Room page's new layout, before the remaining features of step 4. Decided by the Product Owner on 2027-01-01, because the office needs a player that is easy to install and update, and has no TV yet.
6. **Big screen**, last. Repeat the usage measurement before the first release.

## 12. Left to the builder

Libraries and web framework, repository layout, message format, storage tables, code lengths, installer format, reconnect timing, and wording of messages, within the constraints above.

## 13. Needed from the Product Owner

- A free Cloudflare account.
- A Google sign-in client for the site's address.
- A Linux machine with a speaker for step 1.

## 14. Accepted residuals

Known weaknesses that are accepted for the first version and not designed around.

| ID | What happens | Accepted by |
|---|---|---|
| R1 | YouTube's player runs unseen, at least until the big screen is built, which its terms are understood not to allow. `yt-dlp` is unofficial and will break at times. | Product Owner |
| R2 | All rooms share one free allowance; using it up stops every room until 00:00 UTC. | Product Owner |
| R3 | Someone holding the code may join from elsewhere. | Product Owner |
| R4 | Search and auto queue need the owner's player to be online. | Product Owner |
| RC1 | Guests who have left still count for up to an hour, which makes a skip harder for a while. The owner can skip. | Architect; follows from the approved vote rule |
| RC2 | A very long song holds the speaker until it ends, is voted out, or the owner skips it. | Architect |
| RC3 | A song a person adds in the few seconds while an auto pick is starting waits for that auto song to finish. | Architect |
| RC4 | If the service stops at an unlucky moment while two starts overlap, a room nobody can reach may keep the owner's ID, name and picture for up to 3 days, then deletes itself. It holds no place or code. | Product Owner |
