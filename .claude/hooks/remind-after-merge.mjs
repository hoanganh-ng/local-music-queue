// After Claude merges a pull request or pulls, names what the merge left behind:
// issues to close or update, and merged branches and worktrees to delete.
// Only a reminder: it deletes nothing, never blocks, and any problem here stays silent.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const mayBringAMerge = /\bgh\s+pr\s+merge\b|\bgit\s+(?:-C\s+\S+\s+)?pull\b/;
const keep = new Set(["main", "dev"]);
const isCommit = /^[0-9a-f]{40}$/;
const justMergedMs = 15 * 60 * 1000;

function run(command, args) {
  const options = { encoding: "utf8", maxBuffer: 2 ** 26, timeout: 8000, stdio: ["ignore", "pipe", "ignore"] };
  return execFileSync(command, args, options);
}

const lines = (text) => text.split("\n").filter(Boolean);

function branches(text) {
  return lines(text)
    .map((line) => line.split("\t"))
    .map(([tip, ref]) => ({ tip, name: ref.replace("refs/heads/", "") }))
    .filter(({ name }) => !keep.has(name));
}

function worktrees() {
  // The first one is the main folder, which stays.
  const [, ...others] = run("git", ["worktree", "list", "--porcelain"]).trim().split("\n\n");
  return others
    .filter((block) => !keep.has(/^branch refs\/heads\/(.+)$/m.exec(block)?.[1]))
    .map((block) => ({
      tip: /^HEAD (.+)$/m.exec(block)?.[1],
      name: /^worktree (.+)$/m.exec(block)?.[1],
    }));
}

function mergedPullRequests() {
  const fields = "number,title,body,headRefName,headRefOid,mergedAt";
  const args = ["pr", "list", "--state", "merged", "--limit", "200", "--json", fields];
  const all = JSON.parse(run("gh", args)).filter(({ headRefOid }) => isCommit.test(headRefOid));
  return all.sort((a, b) => b.mergedAt.localeCompare(a.mergedAt));
}

// Squash merging leaves no trace of the branch in dev, so `git branch --merged` misses it.
// A branch is done when its last commit is part of what a merged pull request held.
function commitsIn(merged) {
  const heads = merged.map(({ headRefOid }) => headRefOid);
  const reachable = run("git", ["rev-list", "--ignore-missing", ...heads]);
  return new Set([...heads, ...lines(reachable)]);
}

function issueLines(latest) {
  const open = JSON.parse(run("gh", ["issue", "list", "--limit", "100", "--json", "number"]));
  if (open.length === 0) return [];
  const named = new Set(`${latest.title}\n${latest.body}`.match(/#\d+/g));
  const numbers = open.map(({ number }) => `#${number}`);
  const hits = numbers.filter((number) => named.has(number));
  return [
    `- Issues: close or update the ones that pull request #${latest.number} finished or changed. Open now: ${numbers.join(", ")}.` +
      (hits.length > 0 ? ` It names ${hits.join(", ")}.` : "") +
      " GitHub closes an issue by itself only if the pull request says so, as in \"Closes #1\".",
  ];
}

function reminder(command) {
  const merged = mergedPullRequests();
  const named = Number(/\bgh\s+pr\s+merge\s+(\d+)/.exec(command)?.[1]);
  const latest = merged.find(({ number }) => number === named) ?? merged[0];
  if (!latest) return undefined;

  const done = commitsIn(merged);
  const mergedNames = new Set(merged.map(({ headRefName }) => headRefName));
  const local = branches(
    run("git", ["for-each-ref", "--format=%(objectname)%09%(refname)", "refs/heads"]),
  );
  const remote = branches(run("git", ["ls-remote", "--heads", "origin"]));
  const places = [
    ["Worktrees to remove, before their branches (git worktree remove, never --force)", worktrees()],
    ["Local branches to delete (git branch -D)", local],
    ["Branches on GitHub to delete (git push origin --delete)", remote],
  ];
  const left = places
    .map(([label, all]) => [label, all.filter(({ tip }) => done.has(tip)).map(({ name }) => name)])
    .filter(([, names]) => names.length > 0);
  const grown = [...local, ...remote].filter(({ tip, name }) => !done.has(tip) && mergedNames.has(name));

  const justMerged = Date.now() - Date.parse(latest.mergedAt) < justMergedMs;
  if (left.length === 0 && !justMerged) return undefined;
  return [
    "Reminder, not a blocker: clean up after the merged pull request.",
    ...issueLines(latest),
    ...left.map(([label, names]) => `- ${label}: ${names.join(", ")}`),
    ...(grown.length > 0
      ? [
          `- Merged, but with newer commits that are not in the pull request, so ask the user first: ${[...new Set(grown.map(({ name }) => name))].join(", ")}`,
        ]
      : []),
    "Leave a branch or worktree that someone is still working in. Tell the user what you closed, updated, deleted or left alone.",
  ].join("\n");
}

try {
  const { cwd, tool_input: input } = JSON.parse(readFileSync(0, "utf8"));
  if (mayBringAMerge.test(input.command)) {
    process.chdir(cwd);
    const text = reminder(input.command);
    if (text) {
      console.log(
        JSON.stringify({
          systemMessage: "After the merge: check the issues, clear merged branches and worktrees",
          hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: text },
        }),
      );
    }
  }
} catch {
  // A broken reminder must not get in the way of work.
}
