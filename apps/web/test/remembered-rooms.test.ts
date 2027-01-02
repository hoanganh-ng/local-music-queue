// @vitest-environment happy-dom
import { afterEach, expect, test } from "vitest";
import { rememberedRooms } from "../src/remembered-rooms.ts";

afterEach(() => localStorage.clear());

test("remembers the newest 20 codes", () => {
  const rooms = rememberedRooms(localStorage);
  for (let index = 0; index < 21; index++) rooms.remember(`C${index}`, `room-${index}`, null);
  expect(rooms.get("C0")).toBeNull();
  expect(rooms.get("C1")).toBe("room-1");
  expect(rooms.get("c20")).toBe("room-20");
});

test("forgets one room, or all of them", () => {
  const rooms = rememberedRooms(localStorage);
  rooms.remember("AAAAAA", "one", "IT");
  rooms.remember("BBBBBB", "two", null);
  rooms.forget("AAAAAA");
  expect([rooms.get("AAAAAA"), rooms.get("BBBBBB")]).toEqual([null, "two"]);
  rooms.clear();
  expect(rooms.get("BBBBBB")).toBeNull();
});

test("damaged saved rooms are ignored", () => {
  localStorage.setItem("rooms", "{");
  expect(rememberedRooms(localStorage).get("AAAAAA")).toBeNull();
  expect(rememberedRooms(localStorage).last()).toBeNull();
});

test("the last room is the one opened most recently", () => {
  const rooms = rememberedRooms(localStorage);
  expect(rooms.last()).toBeNull();
  rooms.remember("AAAAAA", "one", "IT");
  rooms.remember("BBBBBB", "two", null);
  rooms.remember("AAAAAA", "one", "IT");
  expect(rooms.last()).toEqual({ code: "AAAAAA", name: "IT" });
  rooms.forget("AAAAAA");
  expect(rooms.last()).toEqual({ code: "BBBBBB", name: null });
  rooms.clear();
  expect(rooms.last()).toBeNull();
});
