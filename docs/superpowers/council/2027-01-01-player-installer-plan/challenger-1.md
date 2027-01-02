# Architecture Challenger · Plan round 1

Both supplied digests match. GitHub dev is e81209b. The reviewed code and tests match that commit. Line references below use [plan](plan-r1.md) and [spec](spec.md). This was a read-only review of the proposed work. I did not run an installer, touch the speaker or publish anything.

## P1 · Blocker · The switch refuses itself

Plan 201, 225, 237, 289 and 305–315. On every update or back, the [systemd 255 oneshot](https://www.freedesktop.org/software/systemd/man/255/systemd.service.html) is activating while executing `switch`. The rule rejecting every command except status therefore rejects the switch itself and the `run` it restarts, including rollback. The wrapper also exposes both internal verbs to the owner, so `mueue run` could start a competing player.

Apply the busy check to owner mutations and install only. Keep internal entry points off the public wrapper. Test dispatch of both unit commands while activating, alongside the refusal of a second owner command.

## P2 · Blocker · The bundle runs the development entry

Plan 153, 225, 268 and 322, apps/player/src/main.ts 192–214. When the installed entry imports startPlayer and esbuild combines them, both share the bundle's import.meta.url. Executing program.js satisfies today's main guard on every invocation, even status and install. That starts the development player, potentially downloading yt-dlp and holding the command open.

Move the direct launch and signal wiring into a separate development entry outside the bundle. Point the player script and subprocess test there. Test the extracted program with an unknown command, require exit 2 and no player side effects, then exercise run and graceful stop separately.

## P3 · Major · Recovery depends on files the candidate replaces

Plan 190, 203–207, 214, 272–279 and 305–315, spec 110–118. On a single interrupted update, the old program behind switcher helps only if the switch unit can still launch it. Replacing that unit before validation lets a broken unit or interrupted write disable recovery on boot. Even without a reboot, a rejected restart can throw before the readiness timeout ever runs. The in-memory test simply calls finishSwitch again.

Keep the switch unit and launcher stable across switches. The shown player unit also uses current already, so cut all three replacements and daemon reload from the switch. Keep their invocation and readiness contracts compatible across versions. Treat failed candidate activation as a failed trial and exercise rollback on a rejected restart. Test recovery through the installed switch entry with the candidate unable to execute.

## P4 · Major · A successful trial can be undone halfway through cleanup

Plan 202–207 and 211–215, spec 87 and 114. With A previous and B current, C gets ready, previous becomes B and A is removed. Power goes off before switch.json disappears. Boot re-tests C before the network returns. A timeout restores B with B as its own previous and A gone. Even an already written success result is ignored. The fixed-answer replay test cannot detect this.

Persist the successful decision atomically before changing previous or pruning. Replay only the remaining cleanup once committed. Make pending and return records whole-file replacements too. Cut after each write, change readiness on reboot and assert both links, retained folders and outcome. Include a cut during back. A failed trial should also discard an unreferenced candidate, preserving a candidate that was already previous.

## P5 · Major · The ownership check accepts another profile

Plan 77–86 and 153, apps/player/src/browser.ts 75, 178–185 and test/browser.test.ts 345–364, spec 32 and 100. A stale SingletonLock pointing to a process with the path anywhere in its arguments passes includes(profile). The development snap profile even starts with the installed path. A matching snap scope identifies Brave, not which profile it runs. The consequence is killing another browser or an unrelated process. This is a hard isolation rule even though PID reuse is uncommon.

Read the holder once and require the exact [NUL-separated argument](https://man7.org/linux/man-pages/man5/proc_pid_cmdline.5.html) `--user-data-dir=<profile>` for that browser before signalling its PID or scope. Fail closed on ambiguity. Test the suffix, a bare path, a stale holder and a scope command returning 1 after successful removal. Update the bare-path fixtures. Retain cleanup of a known spawned child that hangs before creating a lock (test/browser.test.ts 268–279).

## P6 · Major · Startup tests still depend on the old order

Plan 58–66, 78 and 153, apps/player/test/main.test.ts 31–41, 84–109, 129–159, 194–196 and 230–236. Every no-page case through openedPlayer waits for an impossible socket. SIGINT waits two seconds for a socket before the five-second browser check completes (src/main.ts 24–29, test/stand-in-server.ts 199). The pairing assertion can run before the message arrives. The outdated case expects 1. The development subprocess will find no seeded binary in its new folder and can reach GitHub.

Wait for the browser directly in opening, SIGINT and no-page tests. Await the printed code, change outdated to 20 in Task 2 and seed the development path in Task 5. Migrate isPageOpen assertions in test/sound-server.test.ts 181–200. Remove the separate five-second reload in src/sound-page.js 66–71 when PageLife owns retries.

## P7 · Major · A required rollback check is missing

Spec 139–143, plan 66, 209–215, 254–260 and 358. On each update where the page remains alive without YouTube readiness, separate socket and boolean tests cannot prove the room survives the switch. The manual trial with changed program.js does not meet the automated requirement. A connection alone can cause a new playback command (packages/core/src/usecases/connect-player.ts 24–36).

Exercise the switch with the existing stand-ins and an open room. Keep the candidate alive and unready through timeout, assert zero candidate sockets, then the same play and position on return with waiting songs and failure count unchanged. Recreate Speaker and AskedSong against one folder across repeated crashes in Task 3, so an in-memory timestamp cannot pass.

## P8 · Major · Renewal drops the promised retry

Plan 114–120, spec 121 and 146. Every transient failed search or mix when the installed binary is current gets no retry. The named negative test explicitly requires this. Limit renewal attempts separately and retry the failed operation once with the usable copy even when unchanged. Cover search and mix. Keeping the negative test would require changing the frozen spec.

## P9 · Major · Reinstall bypasses update safeguards

Plan 202, 232–237 and 325, spec 108–117 and 135. Pasting again on the latest release restarts music despite the required no-op. The repair test cannot prove repair because an existing version directory is retained. On later candidate trials, delegating to latest can also ignore the explicitly selected prerelease. Root refusal is specified only for install.

Cut same-version repair. Apply the normal stopped and version checks to the selected, already verified archive and switch only to a newer one. Test a pinned newer candidate while Latest is still the installed version, and unchanged service on repeat. Refuse root at the common entry before mutations, including before opening the wrapper lock.

## P10 · Major · The release trial can certify different files

Plan 202, 266, 322–334 and 350–360, spec 125–128 and 149. The first trial precedes deployment of install.sh. A failing pre-login check may then change the installer after the trial. The broken local trial also leaves its version directory behind under the current failure rule. Reusing that number later silently runs those bytes instead of the verified archive.

Print a pinned command using the checked-out script for the first trial. Use a distinct disposable trial version and remove it on failure. Require a successful newer-version update as well as the broken trial. If installation instructions or code change, obtain approval for any spec change and repeat affected checks before promotion. Upload both archives and SHA256SUMS explicitly with the tag ([create](https://cli.github.com/manual/gh_release_create)), label arm64 untested and [promote](https://cli.github.com/manual/gh_release_edit) that same tag without rebuilding. Include pnpm-lock.yaml in Task 8 since its player importer at lines 49–60 lacks esbuild.

## P13 · Major · A hand-started player can be missed

Plan 21, 232, 256 and 352, spec 85, apps/player/src/main.ts 52–66 and 145–155. On first install with the existing hand-started service waiting for the cloud, it has already loaded the shared secret but has no browser lock yet. The installer passes the profile check and takes over. The laptop already has a named service for that player.

Check the old mueue-player service and the running legacy entry for this account as well as both profile locations before writing installed files. Test a running legacy player without a profile lock. Keep stopping it an explicit owner step.

## Smaller checks

- **P11 · Minor.** Plan 276–277 and 324–332. A fresh home lacks the lock parent. Define one shared lock location for script and wrapper, available before install without leaving files after a refused check. Run the actual pipe with a space in HOME and contend with the wrapper too. A PATH stub cannot hide an installed absolute /snap/bin/brave, so isolate that probe for the missing-browser test.
- **P12 · Minor.** Plan 179–184, 203–204 and 257, apps/player/src/yt-dlp.ts 6, 27 and 179. If the default 12-second lookup runner is reused, the waiting systemctl client can time out during an ordinary 60-second trial plus return. Give that invocation enough time for both attempts and shutdown. A failing tar proves extraction failure only. Also force a copy failure and check temporary files are gone.

VERDICT: CHANGES REQUIRED 8543301f21f17e57320c8d92f665c8b15f90e3c980289a8c7866a5e0c4e5bc9c
