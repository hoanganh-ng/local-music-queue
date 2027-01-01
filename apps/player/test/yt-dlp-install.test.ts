import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { installYtDlp } from "../src/yt-dlp-install.ts";

const RELEASE = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/";
const BINARY = process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
const BODY = Buffer.from("fake-yt-dlp");
const HASH = createHash("sha256").update(BODY).digest("hex");
const SUMS = `${"0".repeat(64)}  yt-dlp\n${HASH}  ${BINARY}\n${"1".repeat(64)}  yt-dlp_linux_aarch64_extra\n`;

async function folder(): Promise<string> {
  return mkdtemp(join(tmpdir(), "lmq-ytdlp-"));
}

function download(options: {
  sums?: string;
  body?: Buffer;
  sumsStatus?: number;
  bodyStatus?: number;
  interrupt?: boolean;
  onCall?: (url: string) => void;
}): typeof fetch {
  return async (input) => {
    const url = String(input);
    options.onCall?.(url);
    if (url === `${RELEASE}SHA2-256SUMS`) {
      return new Response(options.sums ?? SUMS, { status: options.sumsStatus ?? 200 });
    }
    if (url === `${RELEASE}${BINARY}`) {
      if (options.interrupt) {
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(Buffer.from("partial")));
            controller.error(new Error("cut"));
          },
        });
        return new Response(stream, { status: 200 });
      }
      return new Response(options.body ?? BODY, { status: options.bodyStatus ?? 200 });
    }
    return new Response("missing", { status: 404 });
  };
}

test("an existing finished file is used without any request", async () => {
  const dir = await folder();
  const path = join(dir, BINARY);
  await writeFile(path, "already-here");
  let calls = 0;
  const found = await installYtDlp(
    dir,
    download({
      onCall: () => {
        calls += 1;
      },
    }),
  );
  expect(found).toBe(path);
  expect(calls).toBe(0);
  expect(await readFile(path, "utf8")).toBe("already-here");
});

test("a matching download is moved into place with mode 0755", async () => {
  const dir = await folder();
  const path = await installYtDlp(dir, download({}));
  expect(path).toBe(join(dir, BINARY));
  expect(Buffer.from(await readFile(path))).toEqual(BODY);
  expect((await stat(path)).mode & 0o777).toBe(0o755);
  expect(await readdir(dir)).toEqual([BINARY]);
});

test("a wrong checksum leaves nothing behind", async () => {
  const dir = await folder();
  await expect(
    installYtDlp(dir, download({ sums: `${"a".repeat(64)}  ${BINARY}\n` })),
  ).rejects.toThrow(/checksum/i);
  expect(await readdir(dir)).toEqual([]);
});

test("an interrupted download is not taken for a finished one", async () => {
  const dir = await folder();
  await expect(installYtDlp(dir, download({ interrupt: true }))).rejects.toThrow();
  expect(await readdir(dir)).toEqual([]);
  const path = await installYtDlp(dir, download({}));
  expect(path).toBe(join(dir, BINARY));
  expect(Buffer.from(await readFile(path))).toEqual(BODY);
});

test("a leftover temporary file is not taken for a finished one", async () => {
  const dir = await folder();
  await writeFile(join(dir, `${BINARY}.part`), "partial");
  const path = await installYtDlp(dir, download({}));
  expect(path).toBe(join(dir, BINARY));
  expect(Buffer.from(await readFile(path))).toEqual(BODY);
  expect(await readdir(dir)).toEqual([BINARY]);
});

test("a failed HTTP answer is an error with a clear message", async () => {
  const dir = await folder();
  await expect(installYtDlp(dir, download({ bodyStatus: 503 }))).rejects.toThrow(/503|download/i);
  expect(await readdir(dir)).toEqual([]);
});

test("the checksum line must name the exact file", async () => {
  const dir = await folder();
  const sums = `${HASH}  ${BINARY}_extra\n${"0".repeat(64)}  yt-dlp\n`;
  await expect(installYtDlp(dir, download({ sums }))).rejects.toThrow(/checksum/i);
  expect(await readdir(dir)).toEqual([]);
});

test("any other processor or system gets a clear message", async () => {
  const dir = await folder();
  const platform = Object.getOwnPropertyDescriptor(process, "platform");
  const arch = Object.getOwnPropertyDescriptor(process, "arch");
  Object.defineProperty(process, "platform", { value: "darwin" });
  try {
    await expect(installYtDlp(dir, download({}))).rejects.toThrow(/Linux/i);
  } finally {
    if (platform !== undefined) Object.defineProperty(process, "platform", platform);
  }
  Object.defineProperty(process, "arch", { value: "ia32" });
  try {
    await expect(installYtDlp(dir, download({}))).rejects.toThrow(/x64|arm64|processor/i);
  } finally {
    if (arch !== undefined) Object.defineProperty(process, "arch", arch);
  }
});

test("never uses the system's own yt-dlp", async () => {
  const dir = await folder();
  const path = await installYtDlp(dir, download({}));
  expect(path.startsWith(dir)).toBe(true);
  expect(path).not.toBe("yt-dlp");
});

test("creates the folder when it is missing", async () => {
  const dir = join(await folder(), "nested");
  await mkdir(join(dir, ".."), { recursive: true });
  const path = await installYtDlp(dir, download({}));
  expect(path).toBe(join(dir, BINARY));
});
