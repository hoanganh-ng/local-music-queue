// @vitest-environment happy-dom
import { render } from "preact";
import { afterEach, expect, test } from "vitest";
import { LargeSongPicture } from "../src/song-picture.tsx";
import { until } from "./stand-ins.ts";

const root = document.createElement("div");
const show = (videoId: string) => render(<LargeSongPicture videoId={videoId} />, root);
const shown = () => root.querySelector(".song-picture")?.getAttribute("src");
const address = (videoId: string, name: string) => `https://i.ytimg.com/vi/${videoId}/${name}.jpg`;

/** The browser has loaded the sharp picture, this many pixels wide. */
function load(videoId: string, width: number): void {
  const picture = root.querySelector(`img[src="${address(videoId, "maxresdefault")}"]`);
  if (picture === null) throw new Error("The sharp picture was not asked for");
  Object.defineProperty(picture, "naturalWidth", { value: width });
  picture.dispatchEvent(new Event("load"));
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

afterEach(() => render(null, root));

test("shows the picture every video has, then the sharp one in the same place", async () => {
  show("first");
  const picture = root.querySelector(".song-picture");
  expect(shown()).toBe(address("first", "hqdefault"));
  load("first", 1280);
  await until(() => shown() === address("first", "maxresdefault"));
  // The same element, so that nothing flashes.
  expect(root.querySelector(".song-picture")).toBe(picture);
  expect(root.querySelectorAll("img")).toHaveLength(1);
});

test("keeps the first picture where YouTube answers with its small grey one", async () => {
  show("first");
  load("first", 120);
  await settled();
  expect(shown()).toBe(address("first", "hqdefault"));
});

test("the next song starts with its own picture again", async () => {
  show("first");
  load("first", 1280);
  await until(() => shown() === address("first", "maxresdefault"));
  show("second");
  expect(shown()).toBe(address("second", "hqdefault"));
});
