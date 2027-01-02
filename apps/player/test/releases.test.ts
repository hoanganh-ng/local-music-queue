import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { newestVersion, releases } from "../src/installed/releases.ts";
import { commandHome, version } from "./command-home.ts";

const base = "https://example.invalid/releases";
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

test.each(["latest", "SHA256SUMS", "player-linux-arm64.tar.gz"])(
  "a redirect to plain http is refused",
  async (target) => {
    const { root, request, inputs } = await commandHome();

    request.mockImplementation(async (input) => {
      if (String(input).endsWith(target))
        return redirect("http://example.invalid/tag/player-v1.2.3");
      return new Response(`${"0".repeat(64)}  player-linux-arm64.tar.gz`);
    });
    const { download } = releases("arm64", inputs.tar);
    const attempt =
      target === "latest"
        ? newestVersion(request, base)
        : download(request, base, version("1.2.3"), join(root, "unpacked"));
    await expect(attempt).rejects.toThrow();
    const urls = request.mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => url.endsWith(target))).toBe(true);
    expect(urls.every((url) => url.startsWith("https:"))).toBe(true);
    expect((await readdir(root)).some((name) => name.endsWith(".tar.gz"))).toBe(false);
  },
);

test("an unsafe first request is refused without contacting it", async () => {
  const request = vi.fn<typeof fetch>();
  for (const address of ["http://localhost", "http://127.0.0.1.example.invalid", "file:///tmp"])
    await expect(newestVersion(request, address)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test("the newest version comes only from the end of the final tag path", async () => {
  for (const path of [
    "/other/player-v1.2.3",
    "/tag/player-v1.2",
    "/tag/player-v1.2.3/foo",
    "/tag/player-v1.2.3-beta",
    "/tag/player-v1.2.3/",
  ]) {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(redirect(`${path}?v=/tag/player-v1.2.3`))
      .mockResolvedValueOnce(new Response("1.2.3"));
    await expect(newestVersion(request, base)).rejects.toThrow();
  }
});

test("five redirects work, a sixth stops, with manual redirects and one deadline", async () => {
  for (const hops of [5, 6]) {
    let count = 0;
    const request = vi.fn<typeof fetch>(async () =>
      ++count <= hops
        ? redirect(count === hops ? "/tag/player-v1.2.3" : "/next")
        : new Response(`${"0".repeat(64)}  player-linux-x64.tar.gz`),
    );
    if (hops === 5) expect(await newestVersion(request, base)).toBe("1.2.3");
    else await expect(newestVersion(request, base)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(6);
    const first = request.mock.calls[0]?.[1]?.signal;
    expect(first).toBeInstanceOf(AbortSignal);
    for (const [, options] of request.mock.calls) {
      expect(options?.redirect).toBe("manual");
      expect(options?.signal).toBe(first);
    }
  }
});

test.each(["SHA256SUMS", "player-linux-x64.tar.gz"])(
  "a download over the size limit is cancelled before unpacking %s",
  async (target) => {
    const { root, request } = await commandHome();
    const tar = vi.fn();
    const cancelled = vi.fn();
    request.mockImplementation(async (input) =>
      String(input).endsWith(target)
        ? new Response(new ReadableStream({ cancel: cancelled }), {
            headers: { "content-length": "200000001" },
          })
        : new Response(`${"0".repeat(64)}  player-linux-x64.tar.gz`),
    );
    await expect(
      releases("x64", tar).download(request, base, version("1.2.3"), join(root, "unpacked")),
    ).rejects.toThrow();
    expect(cancelled).toHaveBeenCalledOnce();
    expect(tar).not.toHaveBeenCalled();
    expect(request.mock.calls.every(([, options]) => options?.signal instanceof AbortSignal)).toBe(
      true,
    );
  },
);

test("a checksum download is bounded even without a size header", async () => {
  const { root, request, inputs } = await commandHome();
  const cancel = vi.fn();
  request.mockResolvedValueOnce(
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(65536));
          controller.enqueue(new Uint8Array(1));
          controller.enqueue(new Uint8Array(1));
          controller.close();
        },
        cancel,
      }),
    ),
  );
  await expect(
    releases("x64", inputs.tar).download(request, base, version("1.2.3"), join(root, "unpacked")),
  ).rejects.toThrow();
  expect(cancel).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledOnce();
});

test("a failed download never deletes a file it did not create", async () => {
  const { root, request, inputs } = await commandHome();
  const file = join(root, "player-linux-x64.tar.gz");
  await writeFile(file, "keep");
  request
    .mockResolvedValueOnce(new Response(`${"0".repeat(64)}  player-linux-x64.tar.gz`))
    .mockRejectedValueOnce(new Error("offline"));
  await expect(
    releases("x64", inputs.tar).download(request, base, version("1.2.3"), join(root, "unpacked")),
  ).rejects.toThrow();
  expect(await readFile(file, "utf8")).toBe("keep");
});
