# Diagrams

Five views of the system, four plus one scenario that ties them together, and two state diagrams that add detail to the logical view. They are simplified. Where a diagram and the [design](../superpowers/specs/2026-12-28-shared-speaker-room-design.md) differ, the design wins and the diagram needs fixing.

The five views show the first round of build step 4. The state diagrams show the rules in the core, including some that get their buttons later. Only the core is built so far.

| Diagram | Shows |
|---|---|
| [Logical](1-logical.svg) | The classes that hold the rules |
| [Process](2-process.svg) | What runs at the same time, and who waits for whom |
| [Development](3-development.svg) | Packages, and what may import what |
| [Physical](4-physical.svg) | Where everything runs |
| [Scenario](5-scenarios.svg) | From a chat link to the first song heard. Start here |
| [States of a song](6-song-states.svg) | From waiting to ended, skipped, failed or removed |
| [States of a room](7-room-states.svg) | From a reserved place to closed |

## Keeping them up to date

[depends-on.json](depends-on.json) lists the files each diagram depends on. When Claude Code commits a change to one of them, a hook reminds it to review that diagram. The hook never blocks anything. Commits made without Claude Code get no reminder.

To change a diagram, edit its `.json` file, never the `.svg`. Then rebuild it with the Archify skill, from the repository root. For the physical view:

```sh
A=~/.claude/skills/archify/bin
mkdir -p .archify/diagrams
node $A/archify.mjs finalize architecture docs/diagrams/4-physical.json .archify/diagrams/4-physical.html --quality showcase --json
rm docs/diagrams/4-physical.svg
node $A/export-svg.mjs .archify/diagrams/4-physical.html docs/diagrams/4-physical.svg
```

The type after `finalize` is the `diagram_type` in the `.json` file. Diagrams with `meta.repository` also need `--repo-root .`, because they link to source lines at that commit. The `.html` file is the interactive version; open it in a browser. It stays out of git.
