# Architect response, round 1

- **P1, P3 REFINE, with one mechanism for both.** A room is created without a name, and `tellName` is the only way a name reaches it. `settleStart` uses it before it publishes, `namePlayer` after it has saved. Creating does not change, so an old Room has nothing to drop silently: it has no `rename`, the start is not settled, and the saved wake-up finishes it once the Room is new. An old Registry that ignores the chosen speaker starts the only one there can be. A name given during a start is saved and read again before publication, so it need not be refused. Extra cost: one request for each start.
- **P2 ACCEPT.** A room is told to Home only once published. A rejected close is `try-again`. `start-failed-after-end` needs a confirmed end, and the page looks up what is there before it says anything. Repeating is safe. The step-by-step interruption test and the saved `starting` of today are named tests.
- **P4 ACCEPT, by a simpler rule.** The window closes only on a yes. Unpairing is looked up by its own pairing.
- **P5 ACCEPT.** `Outcome`, with a null name for blank input.
- **P6 ACCEPT.** One limit, 40 characters as people see them, no `maxlength`. A request with more than 1,000 code units is malformed; 40 of the longest emoji in use stay well below it.
- **P7 ACCEPT.** Task 1 takes the replacing away on both sides and keeps the two old requests as thin forms, so Home works after every task. Task 3 switches Home over and removes them. The missing files are named. The song's side moves inside the dialog provider.
- **P8 ACCEPT.** The sentence names what still works. A start without a body is malformed after Task 3.
- **Cuts taken:** the browser tab's title and the guest's naming scene.
