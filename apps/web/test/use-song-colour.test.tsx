// @vitest-environment happy-dom
import { render } from "preact";
import { afterEach, expect, test } from "vitest";
import type { Environment } from "../src/environment.ts";
import { useSongColour } from "../src/use-song-colour.ts";
import { until } from "./stand-ins.ts";

const root = document.createElement("div");

afterEach(() => {
  render(null, root);
  document.documentElement.removeAttribute("style");
});

type Asked = {
  address: string;
  answer: (pixels: Uint8ClampedArray) => void;
  refuse: () => void;
};

/** A page that only takes the song's colour, and the pictures it asked for. */
function page() {
  const asked: Asked[] = [];
  const environment = {
    readPicture: (address: string) =>
      new Promise<Uint8ClampedArray>((answer, reject) => {
        asked.push({ address, answer, refuse: () => reject(new Error("Unreadable")) });
      }),
  } as unknown as Environment;
  function Colours({ videoId }: { videoId: string | null }) {
    useSongColour(environment, videoId);
    return null;
  }
  const show = (videoId: string | null) => render(<Colours videoId={videoId} />, root);
  const picture = async (number: number) => {
    await until(() => asked.length >= number);
    const found = asked[number - 1];
    if (found === undefined) throw new Error("No picture was asked for");
    return found;
  };
  return { show, picture };
}

const plain = (r: number, g: number, b: number) =>
  new Uint8ClampedArray(Array.from({ length: 48 * 27 }, () => [r, g, b, 255]).flat());
const red = plain(200, 30, 30);
const blue = plain(30, 60, 200);

const set = (name: string) => document.documentElement.style.getPropertyValue(name);
const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

test("a late picture of an earlier song changes nothing", async () => {
  const { show, picture } = page();
  show("first");
  const first = await picture(1);
  show("second");
  const second = await picture(2);
  second.answer(blue);
  await until(() => set("--h") !== "");
  first.answer(red);
  await settled();
  expect(Math.abs(Number(set("--h")) - 266)).toBeLessThanOrEqual(2);
});

test("a picture that cannot be read leaves our own colour", async () => {
  const { show, picture } = page();
  show("first");
  (await picture(1)).refuse();
  await until(() => set("--h") !== "");
  expect([set("--h"), set("--c")]).toEqual(["195", "0.07"]);
});

test("asks for the small picture under an address of its own", async () => {
  const { show, picture } = page();
  show("A1b2C3d4E_5");
  expect((await picture(1)).address).toBe(
    "https://i.ytimg.com/vi/A1b2C3d4E_5/mqdefault.jpg?colour",
  );
});

test("keeps the colours until the next picture is read, and takes our own with no song", async () => {
  const { show, picture } = page();
  show("first");
  (await picture(1)).answer(red);
  await until(() => set("--h") === "28");
  show("second");
  await picture(2);
  expect(set("--h")).toBe("28");
  show(null);
  await until(() => set("--h") === "195");
  expect(set("--c")).toBe("0.07");
});

test("an answer after the page has gone changes nothing", async () => {
  const { show, picture } = page();
  show("first");
  const first = await picture(1);
  render(null, root);
  first.answer(red);
  await settled();
  expect(set("--h")).toBe("");
});
