# Named speakers · Spec review 1

The pairing is the right place for “IT”. The owner can choose it again or rename it after a move. Each new room gets a fresh link and an empty queue (`request.md:13–16`). The existing office speaker should keep its pairing and any open room. Its owner sees one card and the room code until they choose a name. Only a new pairing prompts for one.

References below use **Room** for `2026-12-28-shared-speaker-room-design.md`, **Cases** for `2026-12-29-use-cases-and-ports.md` and **Pages** for `2026-12-31-page-design.md` under `docs/superpowers/specs/`.

## C1 · Major · Switching still inherits revocation

Whenever the owner switches from IT to Living room, Cases:66 can be read to require revoking IT after closing its room. That would force the owner to pair it again on return. Unpairing idle IT while Living room plays also fails the “owner has no open room” condition in Cases:50 or risks ending Living room. Pages:246 warns that the open room ends. Today's `packages/core/src/usecases/change-pairing.ts:42–55,69–71` checks and closes by owner. Both outcomes contradict Room:107,115,121–122,134.

**Smallest fix.** Retire replacement in Cases:50,66. Switching closes only the confirmed room and keeps both pairings and names. Unpairing revokes only the selected current pairing. Only warn about and close a room bound to that pairing. A stale confirmation cannot end a later room or affect a later pairing.

## C2 · Major · A browser can reveal a private name

Whenever a second person opens Home on a shared browser after a guest's session expires, the proposed **Back** button can show “IT” before membership is known. See Pages:127,135 and the signed-out “back” scene in `2026-12-31-page-design/home.html:176–178,186,207–208`. Room:113 forbids that. Home reads remembered rooms regardless of account (`apps/web/src/home-page.tsx:20–24,45–48`). Explicit sign-out clears them. Session expiry alone does not (`apps/web/src/use-home.ts:171–178,246–252`).

**Smallest fix.** Leave the name off **Back to your last room**. Keep today's code there. This also avoids keeping stale names after renames.

## C3 · Minor · Define when a switch becomes final

On a switch where the target disconnects between closing IT and starting Living room, “nothing ends” has no clear cutoff (Room:122,126–127,134). Closing deletes the data. The next start checks availability separately (`packages/core/src/usecases/finish-closing.ts:8–11`, `start-room.ts:69–75`).

**Smallest fix.** Recheck the chosen pairing and availability on confirmation before closing. If unavailable then, keep IT. Once IT ends, it stays ended. If the new start fails, tell the owner IT ended and offer Start again. If the new room opened, show it even if its speaker dropped out.

## C4 · Minor · One open room does not guarantee silence elsewhere

Whenever IT loses its connection mid-song and the owner starts music at home before that song finishes, both can sound. Room:121 and `home.html:201` promise more than Room:134,219 allow.

**Smallest fix.** Say “One room open at a time” and retain the existing offline exception. Only the new speaker may receive another song.

## C5 · Minor · Two cards can be indistinguishable

If the office owner leaves both speakers unnamed, both cards read “New speaker · Ready” whenever both are waiting. The owner must guess which one to start or unpair. Equal names have the same problem, including in confirmations (Room:112, Pages:259–262, `home.html:192–195,217–218`).

**Smallest fix.** Use “Speaker” for a lone unnamed player. Distinguish matching labels on Home and in confirmations by stable pairing order, for example “Speaker 1” and “Speaker 2”. Keep those numbers out of rooms.

## Boundaries that hold

- Room:119–120,330 already requires isolation. Starting B sends only B to its room. Reconnecting A waits, even with equal names. Today's owner lookups in `packages/core/src/domain/registry.ts:153–155`, `packages/core/src/usecases/settle-start.ts:16–19` and `route-player.ts:23–28` cannot establish that. The Room checks the pairing it is given (`connect-player.ts:21–25`).
- Room:87,111–115,146–149 and `docs/ARCHITECTURE.md:46,76–77` put the name and current ownership check in the Registry, including when idle. The Room checks in-room permission and shows its own pairing's saved name to members. No separate room name is needed.
- No new polling is required (Pages:141). At one ping per minute, 20 waiting players account for 1,440 billed requests per day for pings alone under Room:263,279,293 (`packages/protocol/src/connection.ts:5–9`, `apps/cloud/src/waiting-players.ts:19–23`). This is an estimate. The early measurement excluded idle players (`docs/checks/2026-12-31-early-usage.md:43–46`).

VERDICT: CHANGES REQUIRED 5aa8ca3187f4ea29f4a24b430e600a15defa04f1ebb80e498d888eb77c292bfc
