# Architect, answer to round 1

The opening number becomes a **turn** that also grows when a room falls asleep: odd while open, even while asleep. One number then names exactly what someone was shown, and the record has one source for "asleep".

| ID | Answer | What changed |
|---|---|---|
| P1 | ACCEPT | Turns. End and Unpair compare ID and turn, in the Registry and again in the Room after passing time. An End without a turn means turn 1, which is the only open time such a page can know: it fits a room that never slept and is refused for every sleep and every later opening. |
| P2 | ACCEPT | `wakes` and `sleeps` are kept in the question. A named `sleeps` must be the person's open room in that turn even without a conflict. `sleep` answers "asleep" only if that step did it. |
| P3 | ACCEPT | A waking under way counts and is shown as the sleep before it. Only a Wake of that sleep may help; other Starts and every Unpair are refused without settling it. |
| P4 | REFINE | The page drops what is unanswered when the turn differs from the last one it saw, and sends nothing but End room while asleep. The Room refuses everything else while asleep, before activity. Commands do not get a turn on the wire: a command on a living connection is delivered in order with the messages around it, so one from before a whole sleep would have to stay under way from then until after the waking. That needs two rare events at once, and the worst is one wanted song or volume change. |
| P5 | ACCEPT | `settleStart` acts only on the place in the turn it asked about; sleeping or later ones are left alone; an orphan is in neither list. `wakeRegistry` notes the turn. |
| P6 | ACCEPT for sleep and for the pages on waking; DEFEND for the waiting player on waking | While a room still holds its place, each event tells its player and pages again. `settle` sends the pages their view again, and it is repeated by the saved wake-up. The note to the waiting player is sent by the Registry to its own socket directly after the save, with no wait for another object in between (`settle-start.ts:15-28`). This is exactly today's start, for every room since the first release; a mechanism for it would be new machinery for both. Pre-hello players say their first word at once after `in-room` and are then told `room-ended`. |
| P7 | ACCEPT, without a guard version | Right before the deploy the Product Owner does something in each open room, which moves every 3-day limit three days away, and starts nothing for a minute. There are only the Product Owner's own rooms. The literal fixture fires a due alarm. |
| P8 | ACCEPT | The stop tests note which side of the room's acceptance was reached, and then use saved wake-ups only. |
| P9 | ACCEPT | Direct users of a change belong to its task, in every package. `api.ts` and Home's requests move to Task 3, the gallery's support to Task 5. |
| P10 | ACCEPT | The player's socket keeps its turn and its first word counts only in that. Nothing changes for the player. |
| P11 | ACCEPT | A sleeping view counts as shown. |
| P12 | ACCEPT | The words move beside the sign-in button. |
| Cuts | ACCEPT | The page connects again only if the same connection showed the sleep. |
