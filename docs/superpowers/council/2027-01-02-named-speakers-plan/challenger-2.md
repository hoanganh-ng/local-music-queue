# Named speakers · Plan review 2

Both hashes match. Line references below are to `2027-01-02-named-speakers-implementation.md` unless another file is named.

- **P1 closed.** Creation still works across versions. An old Room lacks `rename`, so the new Registry leaves the start unpublished. The saved wake-up retries after upgrade. An old Registry can only select its sole player, and an old view falls back to the code without edit controls (87, 119–120, 136–141, 216, `packages/core/src/usecases/wake-registry.ts:7–14`).
- **P2 retained · Minor, interim message only.** Home can no longer open a reservation. A rejected close is uncertain, retries respect the confirmed room ID, and the tests cover interrupted switches and saved starts (87–91, 106–109, 119–122, 174, 189–190). The remaining wording issue is below.
- **P3 closed.** If the owner renames before creation finishes, settlement reads the saved name after the room becomes live. If the earlier of two sends arrives last, its reread sends the newer value again. Both orderings have explicit tests (136–142, 151–152). The same `tellName` step covers P1 and P3.
- **P4 closed.** A matching card cannot dismiss a failed save. The same name can be retried, and unpair recovery checks the selected pairing (142–143, 153, 173–175, 194).
- **P5 closed.** The tagged outcome distinguishes both literal names from blank input and refusal (54–56, 110–111).
- **P6 closed.** The 40-grapheme rule covers multipart emoji within the request bound. Both mockups dropped `maxlength` (86, 112, 172, `home.html:223`, `room.html:790`).
- **P7 closed.** Task 1 keeps Home usable through Task 2. Task 3 moves the callers and removes the temporary routes. Task 4 includes the dialog provider and exercises the laptop pencil (83, 127, 166, 208, 215, 223).
- **P8 closed.** The old tab's compatible pairing actions and incompatible reads and starts are distinguished (29, 77–83, 166).

## Builder note for P2

If one switch ends A and B's publication is delayed by a failed call, the immediate lookup shows no B even though its wake-up can still publish it (90–91, 141, 171–174, `packages/core/test/usecases/start-room.test.ts:419–430`). Prefer the existing `try-again` while settlement is uncertain. Reserve the two-outcome message for a confirmed failure. This affects the interim explanation only. Another tap safely resumes the same start and no extra polling is needed.

The corrections introduce no new blocker or major finding. No design change is needed.

VERDICT: ACCEPTED dd28e068055b2e71fc27df82662b90caadb50bd997e882a893b82bf79bc6a597
