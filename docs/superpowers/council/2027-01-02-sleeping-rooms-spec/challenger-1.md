# Architecture challenge · Sleeping rooms and hosts · Round 1

The two steps fit the request. Keeping one room per speaker solves the holiday and switching cases on its own. Asking the owner on each wake lets Minh run IT while Robin runs Living room (`request.md:13–20`). Keep that split. The main risk is that today an opening, a room and its code all end together.

References below use **Room** for `docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md`, **Pages** for `docs/superpowers/specs/2026-12-31-page-design.md` and **Mockup** for its companion `sleeping.html`. Core paths start at `packages/core/src/`.

## Step 1 · Sleeping rooms

### C1 · Blocker · Recovery can discard the room it should keep

**Trigger and evidence.** Robin starts sleeping IT. The service stops once after reserving a place, before IT accepts the wake. IT already exists. With today's two paths (`spec-r1.md:65–73,127–129`), answering “live” can publish an unaccepted wake. Answering “gone” removes the Registry entry that owns the code (`usecases/settle-start.ts:11–24`, `domain/open-rooms.ts:59–61,77–83`). Finishing today's close removes the record and log (`usecases/finish-closing.ts:8–10`, `ports/room-store.ts:71–72`).

**Smallest fix.** Define recovery after any interrupted save. Without a visitor, sleep finishes with the same code, songs and activity, no player route, runner or place. An unaccepted wake drops only its reservation and keeps the original expiry. An accepted wake finishes once with one place and the agreed runner. Late work from a previous opening cannot release or close a later one. End, unpair and expiry remain final. A failed switch after confirmed sleep leaves the first room asleep and says what happened.

### C2 · Major · An old confirmation can act on a later opening

**Trigger and evidence.** One owner leaves a switch dialog open, switches away and back on a phone, then confirms the old dialog. The same room may now be playing again. Start names just the destination pairing and source room. Unpair compares the pairing and room (`apps/cloud/src/room-entry.ts:19–22`, `usecases/start-room.ts:64–76`, `usecases/unpair-player.ts:23–38`). An unanswered End carries only a command ID and is resent on reconnect (`apps/web/src/page-actions.ts:182–185`, `apps/web/src/room-connection.ts:225–231`). Those checks predate repeated openings (`spec-r1.md:58–82`).

**Smallest fix.** Bind Start, switch, End and Unpair to the state actually shown, including which opening would stop and which sleeping room, if any, would play. Recheck at the change. A stale or legacy action that cannot establish consent changes nothing and asks for a fresh view. Opening an already open room never transfers control.

### C3 · Major · A current song can legally be in the queue too

**Trigger and evidence.** While X plays, its requester queues X again plus four more songs, then switches speakers. This is allowed (`domain/queue.ts:14–18,55–72`). R1 exempts the interrupted X from the five slots but still leaves two copies waiting. Switching during startup also conflicts with the rule that a starting song never goes back to waiting (Room:164–166,235–241, `docs/ARCHITECTURE.md:37`, `spec-r1.md:67–69,147–156`).

**Smallest fix.** Keep the interrupted human song separate from waiting, including while starting, paused or offline. Retire the old play. On wake play it first from zero as a fresh play when the speaker joins. All five waiting entries, including the second X, stay in order. Old reports have no effect. This avoids a special queue exemption.

### C4 · Major · Waking bypasses the failure pause

**Trigger and evidence.** Every time three failures pause a room and the owner switches away and back, automatic playback can consume more waiting songs on the same broken player. Room:224–225 requires explicit Resume. Playback distinguishes the two pause reasons (`domain/playback.ts:8–15,103–109,122–129`). `spec-r1.md:74,105,149–156` resumes both and omits the change to 7.9.

**Smallest fix.** Automatically clear only a deliberate pause. Keep the failure warning and require Resume. Reflect the host's Resume permission in 7.9 in step 2.

### C5 · Major · The owner cannot reliably reach End without playing music

**Trigger and evidence.** Robin switches to Living room and later wants to retire IT's shared link from another browser. Home offers Start. End is inside the sleeping page (`spec-r1.md:79–82,117–121`, Mockup:180,190–203). The card menu offers Rename and Unpair (Pages:260–262). The browser remembers only one last room for Home (`apps/web/src/home-page.tsx:22–24,45–48`). Starting IT can play its songs and stop Living room.

**Smallest fix.** Put **View room** in a sleeping card's existing menu, available even when the speaker is offline. It opens the panel silently. Its Start must ask the same switch question as Home. The mockup goes straight to playing (Mockup:180,194,229–234). Make Unpair warn that it deletes the sleeping room too. Include Pages group 5 in section 9 so the offline warning says when sleep begins (Pages:247,254).

### C6 · Major · Define when the new promise takes effect

**Trigger and evidence.** During the first rollout a single owner can confirm “Its songs are kept” while an older Registry still calls destructive close. An old Room also treats its three-day deadline as deletion (`request.md:29–31`, `usecases/start-room.ts:74–76`, `usecases/room-work.ts:84–90`, `usecases/run-room-event.ts:23–25`). Loading old data alone cannot establish the promise in `spec-r1.md:132–141`.

**Smallest fix.** Enable the new promise only when all participants can honor it. Refuse incompatible transitions safely. Existing open rooms continue on the same pairing, link, play, queue and deadlines, with the owner running them. Already committed endings finish. Unpublished failed starts never become sleepers or extend Room:374's three-day residual. Step 1 needs no host or request behavior.

## Step 2 · Hosts

### C7 · Major · The speaker and the person running a room answer different questions

**Trigger and evidence.** Whenever Minh hosts IT and Robin runs Living room, today's owner lookup finds only one room. The player check can leave the other speaker waiting (`domain/registry.ts:151–174`). If Robin starts a third speaker, “asks nothing” conflicts with putting Living room to sleep. If Minh starts his own speaker, IT is absent from his cards (`spec-r1.md:88–90,107–109,120`, `usecases/read-speakers.ts:14–27`, `apps/web/src/speaker-start.ts:80–90`).

**Smallest fix.** Route, reconnect, rename and unpair by the exact current pairing. Only its published open room accepts that player. Enforce one opening per runner including reservations. From either Start button, confirm only the room the caller runs, even on someone else's speaker. Allow never switches rooms. Update `docs/ARCHITECTURE.md:47` in section 9. Both speakers must reconnect independently and retain their own music.

### C8 · Major · A stale Allow must not approve the next request

**Trigger and evidence.** Minh cancels and asks again while Robin's Home still shows the first request. Alternatively, Allow reaches the service just before the hour and processing stops before the room accepts it. Home can stay stale by design. The hour and the split decision lack a common point of effect (`spec-r1.md:30–33,93–103,119,128–131`).

**Smallest fix.** Apply Allow, Not now and Cancel only to the exact live request in this sleep. A repeated ask cannot renew it. At wake acceptance require current owner approval, an unexpired, uncancelled request, an eligible runner, the connected speaker and a place. Only one request wins. An unsuccessful Allow cannot start music later by itself. Expiry wins at the deadline even if no alarm fired. A successful wake clears all requests.

## Across both steps

### C9 · Minor · Limit what a sleeping page can do and learn

**Trigger and evidence.** Every sleeping visit can arrive by code or remembered room ID (`apps/web/src/room-visit.ts:32–40`). Today's code path admits the visitor and records activity. A member connection gets the full view and log (`usecases/let-in.ts:6–14`, `apps/cloud/src/room-pages.ts:49–79`). `spec-r1.md:69–70,121–123` leaves actions such as reorder and visibility of other people's requests unstated.

**Smallest fix.** Use the same server-side sleeping permissions on both paths. A stranger sees only the generic message and gains no membership. Members see the summary. In step 2 each sees only their own request and the owner sees all requests. Refuse music changes and stop former host privileges immediately. Visits and requests never postpone deletion.

### C10 · Minor · Simplify the waiting experience and account for its cost

**Trigger and evidence.** A tab left open schedules one ping a minute (`apps/web/src/room-connection.ts:272–285`, `packages/protocol/src/connection.ts:5–10`). At the project's 20 to 1, twenty tabs at that rate add 1,440 billed object requests per day (`docs/checks/2026-12-31-early-usage.md:26`). This is an estimate within the daily allowance. “Costs nothing” needs a narrower scope (`spec-r1.md:119–131`, Room:270–277,296).

**Smallest fix.** Promise no periodic work with no connected pages. Include lingering pages in usage accounting. **Leave out** duplicate request controls on Home. The owner already expects to open IT (`request.md:17`). C5 makes that possible without fetching requesters for every card or copying guest profiles into the Registry (Room:86–87,97). Also drop “let that one go first” for a host with no speaker of their own. They have no such action (`spec-r1.md:101,107–109`). Say when they can ask again.

### C11 · Minor · Clarify the retention promise in step 1

**Trigger and evidence.** Each naturally idle room lasts 33 days after last use under `spec-r1.md:61,78,84`. The offer in `request.md:13–14` said a month after last use. Someone who attends once can remain in a regularly woken room indefinitely (`domain/members.ts:56–65`). At expiry the next start is empty under `spec-r1.md:77–82`, yet line 150 limits that rule to manual End.

**Smallest fix.** State that the clock belongs to the room and that waking it can keep past members' details longer. In section 9 say a speaker with no retained room starts empty with a new code.

**Product Owner question** — Should the 30 days begin at the room's last human activity or when it falls asleep, up to three days later?

VERDICT: CHANGES REQUIRED c4b637f9e4005685ca604a66c7033b7dbf3362bebbec50ccdb82d492c34740df
