# Finding and arranging check, 2026-12-31

Group 1 of part 2 of the [page design](../superpowers/specs/2026-12-31-page-design.md): search by words, remove, reorder and icon buttons. Before deploying, a script visited a local copy of the cloud with a second, real player. After deploying, the Product Owner used the real address.

**Result:** works so far in real use. What was not checked is listed at the end.

## Before deploying

The owner was in Chromium; guests were in Firefox and in WebKit at phone size. "Reduce motion" was on. All 34 checks passed, with no page errors.

| Check | Result |
|---|---|
| Search with Vietnamese words | 10 results, mostly in about 2 seconds, once in nearly 7 |
| Search for a live radio | Only songs that can be added are shown |
| `-v --exec x` as a search | Treated as words, nothing found |
| A song link, a playlist link, 201 letters | The song is shown; the other two are refused with a reason |
| Remove | Guests can remove only their own songs. A quick double click or a held Enter key removes one |
| Reorder with the keyboard | Moves one place, says the new place, and the focus stays on the arrow. Guests see the new order and have no arrows |
| Connection lost and back | The page still works |
| End room | Everyone sees that the room has ended |

**Found and fixed:**

- A quick second click on **Remove** also removed the next song.
- Holding Enter on **Remove** emptied the queue.
- The line that says why nothing can be added scrolled out of view.
- A refusal could disappear at once when another change succeeded.
- After a removal, the focus could skip a guest's other songs.

## On the real address

Deployed on 2026-12-31, with the player restarted on the same version. The Product Owner's words on 2027-01-01: "so far so good". Which steps and devices they tried was not written down.

## Not checked

- Search results on a phone or tablet with its real keyboard open.
- A quick double tap on **Remove** on a real iPhone or iPad.
- Safari itself. WebKit, its engine, was used instead.
- A screen reader. It may read a refusal twice when another removal succeeds right after it.

**Known:** if a song starts just as the owner moves another, or the connection drops during a move, the song can land one place off. The owner sees it and can move it again.
