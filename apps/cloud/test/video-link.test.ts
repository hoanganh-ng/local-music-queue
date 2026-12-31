import { expect, test } from "vitest";
import { videoIdFromLink } from "../src/video-link.ts";

const id = "A1b2C3d4E_5";

test.each([
  ["youtube.com", `https://youtube.com/watch?v=${id}`],
  ["www.youtube.com", `https://www.youtube.com/watch?v=${id}`],
  ["m.youtube.com", `https://m.youtube.com/watch?v=${id}`],
  ["music.youtube.com", `https://music.youtube.com/watch?v=${id}`],
  ["youtu.be", `https://youtu.be/${id}`],
  ["http", `http://www.youtube.com/watch?v=${id}`],
  ["spaces around the link", `  https://youtu.be/${id}  `],
  ["a playlist part is ignored", `https://www.youtube.com/watch?v=${id}&list=PLtest`],
  ["a phone watch link with spaces", `  https://m.youtube.com/watch?v=${id}&list=PLtest  `],
] as const)("accepts %s", (_name, link) => {
  expect(videoIdFromLink(link)).toBe(id);
});

test("accepts a link without https", () => {
  expect(videoIdFromLink(`youtu.be/${id}`)).toBe(id);
  expect(videoIdFromLink(`www.youtube.com/watch?v=${id}`)).toBe(id);
  expect(videoIdFromLink(`music.youtube.com/watch?v=${id}`)).toBe(id);
  expect(videoIdFromLink("hello")).toBeNull();
  expect(videoIdFromLink("javascript:alert(1)")).toBeNull();
  expect(videoIdFromLink(`youtube.com.evil.example/watch?v=${id}`)).toBeNull();
});

test.each([
  ["youtube.com/playlist", "https://youtube.com/playlist?list=PLtest"],
  ["/shorts/", `https://www.youtube.com/shorts/${id}`],
  ["youtube.com.evil.example", `https://youtube.com.evil.example/watch?v=${id}`],
  ["evil.example/?u=youtube.com", `https://evil.example/?u=youtube.com/watch?v=${id}`],
  ["javascript:", `javascript:alert(1)`],
  ["an empty text", ""],
  ["spaces only", "   "],
  ["two v values", `https://www.youtube.com/watch?v=${id}&v=xxxxxxxxxxx`],
  ["www.youtu.be", `https://www.youtu.be/${id}`],
] as const)("refuses %s", (_name, link) => {
  expect(videoIdFromLink(link)).toBeNull();
});
