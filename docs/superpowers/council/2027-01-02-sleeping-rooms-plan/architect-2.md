# Architect, answer to round 2

| ID | Answer | What changed |
|---|---|---|
| P4 | ACCEPT | Every page message that changes something carries the turn it was pressed in; missing means 1. `runMemberAction` compares it in one place, before the activity. This also replaces the separate check in `endRoom`. |
| P6 | ACCEPT | The Registry remembers in `telling` that the speaker still has to be told, and its wake-up repeats it. In the stop test the player connects only on that notice. |
| P7 | ACCEPT | Both clocks are checked for each open room before the deploy. No guard version. |
| P13 | ACCEPT | Accepting a waking clears the player and `holdsPlace` in the same save, with a test that holds back the answer to `sleepPlace`. |
