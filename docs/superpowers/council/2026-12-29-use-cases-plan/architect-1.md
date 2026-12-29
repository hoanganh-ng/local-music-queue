# Architect response, plan round 1

All findings accepted; the specification is unchanged.

| ID | Change |
|---|---|
| P1 | A play still loading on return is passed to `playerReturned` as null, so it is always given 60 new seconds. Test covers both histories. |
| P2 | Position reports are numbered within a player connection; the record keeps the newest. |
| P3 | `startRoom` proves an existing room live before returning it, otherwise closes it and starts again. Test covers an interrupted ending and an overdue expiry. `routePlayer` states what a player does on `room-ended`. |
| P4 | A failed `go-to-room` changes nothing. |
| P5 | Lookups carry an `order` from a counter in the record instead of a time. |
| P6 | `connectMember` returns the person's own kept results. |
| P7 | A link lookup stores its video ID and keeps only that video. |
| P8 | Views carry `actions` and `canRemove`. `runMemberAction` also requires `from.connection` to be that person's open page, so a big screen cannot act. |
| P9 | `runRoomEvent` takes `respond(record)`, and views are built from the final record. |
| P10 | `atEveryStop` stops before every save, send and notice. Endings, starts, replacing and unpairing use it, run saved wake-ups before any retry, and check the former player at each stop. |
| P11, P12 | The listed cases are now named checks in Tasks 2, 9, 10, 12-16. |
| P13 | Seeds are listed with the task that replaces each; checks needing later actions moved to Tasks 13 and 15; ports arrive at first use; `Party` declares `world` and `room`. |
| P14 | Design wording keeps rolling window, per room, across pages, asked last. |
| P15 | The comparison is the play's ID, paused and volume. |

Evidence (a claim to you): the plan's 41 test cases pass against the revised throwaway prototype, as do seven further tests of the riskier "Also prove" lines. Undoing P1, P2, P5 or the close-before-revoke order in the prototype makes a plan test fail.
