import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** A Node stand-in for Brave: records how it was started and can hold a profile. */
export async function writeStandInBrowser(
  folder: string,
  options: {
    readonly argsFile: string;
    readonly writeProfile?: boolean;
    readonly exitAtOnce?: boolean;
    readonly busyFile?: string;
    readonly hangWithoutPipes?: boolean;
    readonly openPage?: boolean;
  },
): Promise<string> {
  const path = join(folder, "stand-in-browser");
  const source = `#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createReadStream, writeSync } from "node:fs";
const args = process.argv.slice(2);
writeFileSync(${JSON.stringify(options.argsFile)}, JSON.stringify({
  argv: args,
  execPath: process.argv[1],
  pid: process.pid,
}));
const dirFlag = args.find((arg) => arg.startsWith("--user-data-dir="));
const dir = dirFlag === undefined ? "" : dirFlag.slice("--user-data-dir=".length);
const busy = ${JSON.stringify(options.busyFile ?? "")};
if (busy !== "" && existsSync(busy)) process.exit(1);
if (${options.exitAtOnce === true ? "true" : "false"}) process.exit(1);
// Fill the debugging pipe first: if nobody reads it, this blocks and the profile is never written.
try { writeSync(4, "x".repeat(256 * 1024)); } catch {}
if (${options.writeProfile !== false ? "true" : "false"} && dir !== "") {
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + "/Local State", "{}");
}
if (${options.openPage === true ? "true" : "false"}) {
  const address = args.at(-1) ?? "";
  const events = address.endsWith("/") ? address + "events" : address + "/events";
  fetch(events).then(async (response) => {
    const reader = response.body?.getReader();
    if (reader === undefined) return;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
      }
    } catch {}
  }).catch(() => undefined);
}
function leave() { process.exit(0); }
try {
  const input = createReadStream("", { fd: 3 });
  input.on("end", leave);
  input.on("error", leave);
  input.on("close", leave);
  input.resume();
} catch {
  if (${options.hangWithoutPipes === true ? "true" : "false"}) setInterval(() => {}, 1000);
  else leave();
}
setInterval(() => {
  try { writeSync(4, "x"); } catch {}
}, 20);
`;
  await writeFile(path, source);
  await chmod(path, 0o755);
  return path;
}
