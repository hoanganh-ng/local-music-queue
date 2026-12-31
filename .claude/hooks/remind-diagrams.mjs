// After Claude commits, names the diagrams that may now be out of date.
// Only a reminder: it never blocks, and any problem here stays silent.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const isCommit = /\bgit\s+(?:-C\s+\S+\s+)?commit\b/;

function changedInLastCommit(cwd) {
  const args = ["show", "--format=", "--name-only", "--no-renames", "-z", "HEAD"];
  return execFileSync("git", args, { cwd, encoding: "utf8" }).split("\0").filter(Boolean);
}

function diagramsToReview(dependsOn, changed) {
  return Object.entries(dependsOn)
    .filter(([name]) => !changed.includes(`docs/diagrams/${name}.json`))
    .map(([name, paths]) => ({
      name,
      because: changed.filter((file) =>
        paths.some((path) => (path.endsWith("/") ? file.startsWith(path) : file === path)),
      ),
    }))
    .filter(({ because }) => because.length > 0);
}

try {
  const { cwd, tool_input: input } = JSON.parse(readFileSync(0, "utf8"));
  if (isCommit.test(input.command)) {
    const list = new URL("../../docs/diagrams/depends-on.json", import.meta.url);
    const due = diagramsToReview(JSON.parse(readFileSync(list, "utf8")), changedInLastCommit(cwd));
    if (due.length > 0) {
      const lines = due.map(({ name, because }) => {
        const more = because.length > 3 ? ` and ${because.length - 3} more` : "";
        return `- ${name}: ${because.slice(0, 3).join(", ")}${more}`;
      });
      const text = [
        "Reminder, not a blocker: the last commit changed files these diagrams depend on.",
        ...lines,
        "Check whether each one is still correct. If not, update it as docs/diagrams/README.md describes. Tell the user which you updated or left alone.",
      ].join("\n");
      const names = due.map(({ name }) => name).join(", ");
      console.log(
        JSON.stringify({
          systemMessage: `Diagrams to review: ${names}`,
          hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: text },
        }),
      );
    }
  }
} catch {
  // A broken reminder must not get in the way of work.
}
