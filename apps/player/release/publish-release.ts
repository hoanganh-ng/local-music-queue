import { execFileSync } from "node:child_process";
import { join } from "node:path";
import player from "../package.json" with { type: "json" };
import { parseVersion } from "../src/version.ts";

const repo = "hoanganh-ng/local-music-queue";

class PublishError extends Error {}

function git(...args: string[]) {
  return execFileSync("git", args, { encoding: "utf8", stdio: "pipe" }).trim();
}

function publish() {
  const version = parseVersion(player.version);
  if (!version) throw new PublishError("Invalid player version.");
  const tag = `player-v${version}`;
  if (git("status", "--porcelain")) throw new PublishError("There are uncommitted changes.");
  const commit = git("rev-parse", "HEAD");
  git("fetch", "--no-tags", "origin", "dev");
  try {
    git("merge-base", "--is-ancestor", commit, "origin/dev");
  } catch (error) {
    // Only exit 1 means the commit is not an ancestor.
    if (!(error instanceof Error && "status" in error && error.status === 1)) throw error;
    throw new PublishError("Cannot confirm that this commit is on origin/dev.");
  }
  if (git("tag", "--list", tag) || git("ls-remote", "--tags", "origin", `refs/tags/${tag}`))
    throw new PublishError(`The tag ${tag} already exists.`);

  const files = ["player-linux-x64.tar.gz", "player-linux-arm64.tar.gz", "SHA256SUMS"];
  execFileSync(
    "gh",
    [
      "release",
      "create",
      tag,
      "--repo",
      repo,
      "--prerelease",
      "--target",
      commit,
      "--notes",
      "The arm64 build is untested.",
      ...files.map((name) => join(import.meta.dirname, "../dist", name)),
    ],
    { stdio: "pipe" },
  );
  console.log(`MUSIC_QUEUE_VERSION=${version} bash apps/web/public/install.sh`);
  console.log(`gh release edit ${tag} --prerelease=false --latest --repo ${repo}`);
}

try {
  publish();
} catch (error) {
  // Git and gh errors may include private details.
  console.error(
    error instanceof PublishError
      ? error.message
      : "Could not publish the player. Check git and gh.",
  );
  process.exitCode = 1;
}
