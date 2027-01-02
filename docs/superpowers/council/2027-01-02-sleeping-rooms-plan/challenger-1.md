# Sleeping rooms, plan challenge 1

**Changes required.** The two save orders fit the design. The main gap is that an opening number identifies a cycle, while several decisions also depend on whether that cycle is reserved, open or asleep. The fixes below fit step 1 of the frozen design. Only accepting the data loss in P7 would require changing it.

Line references use [Plan](../../plans/2027-01-02-sleeping-rooms-implementation.md) (identical to [round 1](plan-r1.md)) and [Design](../../specs/2027-01-02-sleeping-rooms-design.md) (SHA-256 `a641a81a437c108cba4acb338a93e58399486b2bbef98589fceeb57325b25ed9`). Source paths use `core` for `packages/core/src`, `cloud` for `apps/cloud/src` and `web` for `apps/web/src`. Static review against `5a059704`. No implementation or checks run.

## P1 · Blocker · An old End or Unpair can delete the first sleep

**Trigger.** An owner leaves Unpair open across the three-day limit, or confirms End on an old page after sleep. This works on every first sleep. Even a new page's delayed End for open N can arrive after sleep N.

**Evidence.** Plan 30, 39, 74–85, 158, 174, 187, 240–246, 255 and 334 give both states the same ID and opening. A missing End opening becomes 1. Today's page ignores an unknown view and sends that bare command (`web/room-connection.ts:198–204`, `web/page-actions.ts:182–185`, `apps/cloud/test/room-connections.test.ts:211–219`). The current Unpair comparison even passes if the confirmed room has disappeared (`core/usecases/unpair-player.ts:23–38`). This violates Design 136.

**Smallest fix.** Require the observed opening **and open/sleeping state** for End and Unpair. Reject an unversioned End. Compare the entire observation, including absence, in the Registry where applicable and again in the Room after passing time, before activity or closing (`core/usecases/run-room-event.ts:51–56,91–95`). Keep the final no-room check. Test bare End, open N → sleeping N for both dialogs, disappearance, and a freshly confirmed sleeping End.

## P2 · Major · A switch must preserve both sides of the question

**Trigger.** A single owner agrees after the source fell asleep. With no conflict left the normal reserve path can start the destination. Alternatively, while a Wake question is open, the owner ends the destination in another tab and returns. Refreshing the list can turn Wake into Start.

**Evidence.** Plan 94–108, 229–233, 254 and 322–326. The server only reaches today's confirmation check on conflict (`core/usecases/start-room.ts:39–49,64–76`). The proposed question omits `wakes`. Home refreshes speakers while retaining the question (`web/use-home.ts:117–122,200–204,244–267`, `web/speaker-start.ts:17–37`). Plan 272 and 383 can pass even if a stale dialog starts music.

**Smallest fix.** Capture both observations, including null, when asking. On initial submission require a named source still to be open in that opening, even without a conflict. Distinguish a sleep performed by this switch from finding the source already asleep or gone after passing time. On mismatch refresh and stop. Preserve navigation to an already open destination (Design 136). Test both examples on confirmation.

## P3 · Major · A pending wake can issue a valid card for a future sleep

**Trigger.** A second tab reads Home during a wake from 1 to 2. If the sleeping card contains the reserved 2, a Wake or Unpair from that card can match after 2 opens and sleeps again. Unpair remains available even if Wake is disabled (`web/speaker-cards.tsx:46–60`). This takes one read during a reservation, then ordinary use.

**Evidence.** Plan 74–84, 108, 250–258 says to display a pending wake as sleeping and let a second request help. It leaves the displayed number and eligible helper unspecified. The reservation is already in the open list (`core/usecases/start-room.ts:107–124`, `core/usecases/read-speakers.ts:19–26`). This defeats the stale Start check in [council summary](../2027-01-02-sleeping-rooms-spec/summary.md#L12-L13).

**Smallest fix.** Show the preceding sleep while pending and allow only a matching Wake to help. Reserve the unconditional open shortcut for a published room. Refuse stale Unpair before invoking settlement. Today's check settles first (`core/usecases/unpair-player.ts:23–31`), which under Plan 183 could cancel a valid wake. Hold Wake, read Home, finish Wake, sleep again and replay that card. During the hold try an old Start, stale Unpair and matching second Wake. Check member and stranger joins count no wrong code, since today's `core/usecases/join-room.ts:35–41` counts every pending start.

## P4 · Major · A page can miss the entire sleep and replay old commands

**Trigger.** A phone loses connectivity with a queue move outstanding. The owner switches away and back. The phone receives open N+1 directly, with the same person and retained entry. This is ordinary reconnect behaviour.

**Evidence.** Plan 162–174, 335 and 351 only cover receiving sleep and only version End. `web/room-connection.ts:213–231` resends on the first room view, as required by `apps/web/test/room-connection.test.ts:467–482`. A volume timer survives unmount (`web/volume.tsx:80–89`). Ordinary commands carry no opening (`packages/protocol/src/from-page.ts:6–23`). Even a refused action can renew activity (`core/usecases/run-room-event.ts:46–56`). Design 68 and 135 prohibit these effects.

**Smallest fix.** On an opening change, clear pending actions, searches, timers and dialogs before replay. Keep same-opening retry. Bind mutations to the opening where they originated and check it before activity, including late wire messages from older pages. Test direct N → N+1, a delayed command and an unchanged expiry.

## P5 · Major · A late settlement can mistake a retained room for an orphan

**Trigger.** Two Wake calls settle N. Hold one “open” reply. The other publishes, then the owner switches away before the reply returns. The Registry still knows N, now sleeping without a place. One delayed reply suffices in the double-Wake case.

**Evidence.** Plan 80, 180–183, 236–238 and 251–254 retain the instruction to end an open room without a place. Today's settlement deletes `starting` by ID, searches only open places and closes on absence (`core/usecases/settle-start.ts:12–28`). The published path also closes on a negative liveness check (`core/usecases/start-room.ts:90–95`). Checking the number alone permits deleting sleep N, contrary to Design 134–135.

**Smallest fix.** Apply a settlement only to its matching reservation. A matching published success can return success again. A retained sleeper or later opening must survive untouched, including its alarm. Limit orphan cleanup to a fresh creation absent from **both** lists. Capture ID and opening when taking due work (`core/usecases/wake-registry.ts:8–14`). Test the held reply and a duplicate old `sleepPlace` delivered during the next reservation.

## P6 · Major · Saved state can recover while live sockets stay stranded

**Trigger.** One interruption between saving sleep and notifying a paused speaker and its pages, or between publishing Wake and telling the waiting speaker to reconnect. Surviving sockets can continue answering keep-alives without another application event.

**Evidence.** Plan 179–180, 188–189 and 196–197 clear the player and compare views. `core/usecases/run-room-event.ts:36–38,91–95` saves before sending. `core/usecases/room-work.ts:66–72,127–132,201–214` filters the former player and unchanged views. `cloud/room-object.ts:155–166,182–185` only sends everyone away on deletion. On Wake, `core/usecases/settle-start.ts:15–28` clears the last retry before sending (`core/usecases/change-registry.ts:25–27`). See `cloud/room-sockets.ts:47–52`, `cloud/waiting-players.ts:19–23,36–42`. The installed player forgets and reconnects on `room-ended` (`apps/player/src/cloud-connection.ts:170–186,225–228`).

**Smallest fix.** Make the existing recovery steps repeat the handoff until attempted, scoped to the applicable opening. On sleep, include pre-hello players and refresh surviving pages without ending them. On wake, cover both the page view and waiting player. Exercise both stops with sockets retained and no manual reconnect. Check actual waiting, routing and playback (Design 73–75, 128, 133–134, 147–149).

## P7 · Major · The deployment table permits loss at the old deadline

**Trigger.** Once per rollout, any still-open room whose three-day limit comes due on old Room code can disappear without a click. An overdue alarm can do the same.

**Evidence.** Plan 21–23 and 39–43 allow that deletion. Design 141 exempts endings already saved. The old alarm can newly save closing and call the unchanged `releasePlace` (`cloud/room-object.ts:96–105`, `core/usecases/room-work.ts:84–90`, `core/usecases/finish-closing.ts:8–10`, `cloud/registry-object.ts:105–107`). Renamed switch methods cannot protect that path. Plan 296–304 tests old data on new code and absence of methods. Neither executes a mixed switch.

**Smallest fix.** Define the protected cutover. For the known rooms, verify a window clear of both deadlines, overdue work and in-flight old destructive switches before enabling the new behaviour. Defer cutover if that cannot be established, or stage a compatible guard first. Exercise old/new Worker → Registry and Registry → source Room in both directions, checking the source survives. For the literal live fixture, fire an actually due three-day alarm, with no earlier auto-queue deadline, then assert the original activity time plus 30 days, code, position and log. Forcing an early alarm only reschedules it (`apps/cloud/test/objects.test.ts:224–231`, `core/domain/room-schedule.ts:28–41`). Keep the separate saved-ending case.

## P8 · Major · The stop tests allow the wrong side of acceptance

**Trigger.** At each injected stop, losing an accepted wake or playing after a failed one can satisfy Plan 265. A manual retry in 274 can hide a stranded reservation. Counting one wake log at 267 cannot prove one playback.

**Evidence.** Design 143–151 requires distinct results without help. `packages/core/test/usecases/world.ts:457–475` includes stop zero. `packages/core/test/usecases/end-room.test.ts:40–46` already distinguishes a committed change before advancing time. A previously heard song need not emit another start event (`core/domain/room.ts:260–264`).

**Smallest fix.** Record whether the Room accepted before advancing only saved alarms. Before acceptance require the same sleeper, code, expiry, no place and no play. After acceptance require one open room, runner, place, wake line and one fresh play for the playable fixture. Use observed playback IDs (`world.ts:416–445`). Check switch recovery before retrying. For stop zero use a due quiet alarm for autonomous sleep. For End, Unpair and expiry assert deletion after closing is saved, including stops between release and removal.

## P9 · Blocker · The fixed file boundaries prevent green intermediate commits

**Trigger.** Every Builder following Plan 17, 25 and 141 encounters these dependencies. `package.json:10–14` checks the entire workspace, including the probe.

- **Task 1** changes `tick`, removes a schedule export, changes `startRoom` and adds an event (Plan 66, 92–112). Direct callers still use the old contracts in `core/usecases/room-work.ts:84–89`, `room-view.ts:12,93` and `start-room.ts:112–114`. The exhaustive mapper in `log-line.ts:45–94` also needs the event.
- **Task 2** restricts web edits to words (Plan 146, 162–175). Explicit return unions such as `core/usecases/add-song.ts:18–20`, `RoomMessage` in `messages.ts:27–52`, and `web/room-connection.ts:198–204` forwarding to `web/page-actions.ts:48,187` cannot accept the new cases. A defaulted End opening is required on parsed output (`packages/protocol/src/from-page.ts:26`), breaking constructors and round trips (`web/page-actions.ts:182–185`, `apps/cloud/probe/stand-ins.ts:125–126`, `packages/protocol/test/messages.test.ts:48–84`).
- **Task 3** changes the HTTP form and switch result. Existing cloud tests post `ends`, strip new fields and expect destruction and a different ID (`apps/cloud/test/sockets.ts:160–183`, `apps/cloud/test/switch-and-unpair.test.ts:34–56`).
- **Task 5** needs Task 6's API to retain openings and send Wake (Plan 313, 333, 345–346, 362–367, `web/api.ts:10–16,51–55`). The gallery emits only `room` (`apps/web/gallery/main.tsx:35–45`, `scenes.ts:7–24`).

**Smallest fix.** Extend line 25 to direct consumers, schemas, fixtures and affected tests in the same task. Drop “web only the words”. Move the shared API, question data and gallery support into Task 5. Use the connected ID already held in `web/room-visit.ts:85–98` for Wake. Leave card presentation in Task 6.

## P10 · Minor · A delayed player hello can replace the new connection

**Trigger.** An old route or pre-hello socket survives sleep and its first hello arrives after a different connection has entered the next opening. This requires overlapping connections and unusually delayed delivery.

**Evidence.** Plan 188 and 207 test before Task 3 implements wake. Only the pairing travels with the route and socket (`cloud/worker.ts:76–80`, `cloud/room-sockets.ts:32–38`). It still matches at hello (`core/usecases/connect-player.ts:21–36`). Replacement makes the newer player exit (`cloud/room-player.ts:90–97`, `apps/player/src/cloud-connection.ts:240–243`).

**Smallest fix.** Carry the routed opening inside the cloud through hello and check it before replacement. Cover an old hello after Wake in Task 3 or 4. Keep the installed player and its protocol unchanged.

## P11 · Major · A remembered sleeper seen ending can rejoin by code

**Trigger.** A returning member opens a remembered sleeping link, then the owner ends it or it expires. This is the ordinary remembered-link path.

**Evidence.** Plan 319 and 335–336 set `view` to null while sleeping. `web/room-visit.ts:101–120` treats precisely that as a stale remembered ID on ending, forgets it and posts Join. The member can see a wrong-code refusal in place of the ending.

**Smallest fix.** Count either view as shown for the address, name and end decision. Extend `apps/web/test/pages.test.tsx:252–260` to assert no Join after a displayed sleeper ends. Also cover Plan 33's dropped socket returning directly to an open room with activity.

## P12 · Major · Home sign-in misses the retention notice

**Trigger.** Every owner signing in through Home bypasses the room invitation.

**Evidence.** Design 85 and Plan 339 require the disclosure. Task 5 lists the invitation in `web/room-page.tsx:82–97`. Home renders `web/speaker-panel.tsx:129–146` independently. Neither task lists the shared form.

**Smallest fix.** Put the text once beside the actual sign-in button in `web/sign-in.tsx:26–55`, remove the room-only copy and verify both entry points.

## Cuts

Skip Plan 335's extra reconnect when a **new** socket already opens into the awake room. That path already supplies activity (`cloud/room-pages.ts:58–73`). Only the still-connected sleeping page needs to recover missing history. Use one shared “back” gallery scene across Plan 331 and 366. No host machinery, new player release or periodic sleeping-room polling is needed.

VERDICT: CHANGES REQUIRED 058b6aa8bd2bb485808125f01d7089aad95097e12505cab4504276f4b919d019
