# Architect response, plan round 1

- **P1 ACCEPT.** The busy check is for the owner's commands and `install`. The command `mueue` can reach only `owner <word>`.
- **P2 ACCEPT.** `development.ts` is the development entry; `main.ts` starts nothing by itself. The test of the unpacked program covers it.
- **P3 ACCEPT by removal.** A switch changes links only. Unit files and the command are written once. A refused restart is a failed trial.
- **P4 ACCEPT.** One record with a step, replaced whole. A decision is written before anything is cleaned up and never tried again.
- **P5 REFINE.** The exact option with the exact profile, yes. But not as a NUL-separated argument: the running Brave shows its command line as one text with spaces (looked at on the laptop). That match would never have recognised the real Brave. So the option must be followed by a space, a NUL or the end.
- **P6 ACCEPT.** The tests are named in tasks 1, 2 and 5; the page keeps one way of loading again.
- **P7 ACCEPT.** An automated test of the failed trial with an open room, up to the player's side of it: no connection, then the same play. The Room's queue and failure count cannot change without a connection; that is covered in core and once more by hand. Repeated crashes use new objects on one folder.
- **P8 ACCEPT.** One more try, with a new copy or the old one.
- **P9 ACCEPT by removal.** Installing the same version again changes nothing.
- **P10 ACCEPT.** Pinned line with the project's own script; trial versions 9.0.0 and 9.0.1 from a local folder; a change means a new version and checks again. A failed version is removed (P4).
- **P11 ACCEPT.** One lock in the runtime folder. The missing Brave is tested on a changed copy of the script.
- **P12 ACCEPT.** 5 minutes for the switch; a failing copy is tested.
- **P13 ACCEPT, one rule.** A process with an argument ending in `apps/player/src/main.ts`, which covers the laptop's service, or a held profile in either place.
