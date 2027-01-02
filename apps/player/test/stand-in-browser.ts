import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** A Node stand-in for Brave: records how it was started, can hold a profile, and closes when its page is told to. */
export async function writeStandInBrowser(
  folder: string,
  options: {
    readonly argsFile: string;
    readonly writeProfile?: boolean;
    readonly exitAtOnce?: boolean;
    readonly busyFile?: string;
    readonly openPage?: boolean;
    readonly isReadyFile?: string;
    readonly silentFile?: string;
    readonly aliveFile?: string;
    readonly breakFile?: string;
    readonly playFile?: string;
  },
): Promise<string> {
  const path = join(folder, "stand-in-browser");
  const source = `#!/usr/bin/env node
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
writeFileSync(${JSON.stringify(options.argsFile)} + "." + process.pid + ".part", JSON.stringify({
  argv: args,
  execPath: process.argv[1],
  pid: process.pid,
  display: process.env.DISPLAY,
  wayland: process.env.WAYLAND_DISPLAY,
  pulseSink: process.env.PULSE_SINK,
}));
renameSync(${JSON.stringify(options.argsFile)} + "." + process.pid + ".part", ${JSON.stringify(options.argsFile)});
const dirFlag = args.find((arg) => arg.startsWith("--user-data-dir="));
const dir = dirFlag === undefined ? "" : dirFlag.slice("--user-data-dir=".length);
const busy = ${JSON.stringify(options.busyFile ?? "")};
if (busy !== "" && existsSync(busy)) process.exit(1);
if (${options.exitAtOnce === true ? "true" : "false"}) process.exit(1);
if (${options.writeProfile !== false ? "true" : "false"} && dir !== "") {
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + "/Local State", "{}");
}
if (${options.openPage === true ? "true" : "false"}) {
  const address = args.at(-1) ?? "";
  const base = address.endsWith("/") ? address : address + "/";
  const events = base + "events";
  const report = base + "report";
  const isReadyFile = ${JSON.stringify(options.isReadyFile ?? "")};
  const silentFile = ${JSON.stringify(options.silentFile ?? "")};
  const aliveFile = ${JSON.stringify(options.aliveFile ?? "")};
  const breakFile = ${JSON.stringify(options.breakFile ?? "")};
  const post = (body) => {
    void fetch(report, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => undefined);
  };
  const postAlive = () => {
    if (silentFile !== "" && existsSync(silentFile)) return;
    const isReady = isReadyFile === "" || existsSync(isReadyFile);
    void fetch(report, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "alive", isReady }),
    })
      .then((response) => {
        if (!response.ok || aliveFile === "") return;
        const beside = aliveFile + ".part";
        writeFileSync(beside, JSON.stringify({ isReady }));
        renameSync(beside, aliveFile);
      })
      .catch(() => undefined);
  };
  let pending = "";
  const obey = (text) => {
    pending += text;
    const pieces = pending.split("\\n\\n");
    pending = pieces.pop() ?? "";
    for (const piece of pieces) {
      const line = piece.split("\\n").find((entry) => entry.startsWith("data:"));
      if (line === undefined) continue;
      const call = JSON.parse(line.slice(5).trim());
      if (call.call === "close") process.exit(0);
      if (call.call === "play") {
        const file = ${JSON.stringify(options.playFile ?? "")};
        if (file) writeFileSync(file, JSON.stringify(call));
        post({ type: "started", play: call.play });
      }
    }
  };
  const openStream = async () => {
    const hold = new AbortController();
    let broke = false;
    const response = await fetch(events, { signal: hold.signal });
    const reader = response.body?.getReader();
    if (reader === undefined) return;
    postAlive();
    const alive = setInterval(postAlive, 100);
    const watchBreak = breakFile === "" ? null : setInterval(() => {
      if (!existsSync(breakFile)) return;
      unlinkSync(breakFile);
      broke = true;
      hold.abort();
    }, 20);
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        obey(Buffer.from(chunk.value).toString());
      }
    } catch {}
    clearInterval(alive);
    if (watchBreak !== null) clearInterval(watchBreak);
    if (broke) await openStream();
  };
  openStream().catch(() => undefined);
}
setInterval(() => {}, 1000);
`;
  await writeFile(path, source);
  await chmod(path, 0o755);
  return path;
}
