# Request

Plan stage of the player installer council. The Product Owner asked for it on 2027-01-01, and approved the specification that day after the council had accepted it.

- Accepted specification: `bf3cc161c41863801e33fb067c92a92396dd9fd6eda5174c2a7799e1e8de145a` (`spec.md`), record in ../2027-01-01-player-installer-spec/. It is frozen here. Its status line is updated after this stage.
- **Confirmed by the Product Owner:** the command name `mueue`; the player as "Latest" on the releases page; "Update your player" on the pages waits for the first change of the message version; uninstalling changes the machine only, with Unpair on the Home page first.
- Architect: the Claude Code session that wrote the plan. Challenger: Codex CLI, read-only.
- Code baseline: e81209b (dev), 1356 passing tests.
- The Product Owner wants small rounds, and only what people would really notice fixed. Rare cases go to a list.

**Tried on the Product Owner's laptop for this plan** (Ubuntu 24.04, systemd 255.4, Brave snap, a throwaway profile, cleaned up):

- A service with `Restart=on-failure`, `RestartSteps` and `RestartMaxDelaySec`: after 4 restarts and 10 seconds of good running `NRestarts` was still 4; `reset-failed` on the running service set it to 0.
- Brave frozen through its scope with SIGSTOP: 15 seconds after its service and screen had ended it was still there, state T. `kill -KILL` on a process of the snap: permission denied. `systemctl --user kill --signal=SIGKILL <scope>`: exit 1, "Failed to send signal SIGKILL to auxiliary processes", and all its processes were gone.
- Brave started with `PULSE_SINK=no_such_output`: its stream went to the computer's default output.
- The account is not in the group `audio`; `/dev/snd/controlC0` has an access entry for the signed-in user. Lingering is on.
- `https://github.com/hoanganh-ng/local-music-queue/releases/latest` redirects to `…/releases/tag/<tag>`. Node.js 24.24.0 has linux-x64 and linux-arm64 builds.
