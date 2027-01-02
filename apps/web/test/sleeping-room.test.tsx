// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { dayOf } from "../src/time-of-day.ts";
import { roomView, type StandInSocket, sleepingView, until } from "./stand-ins.ts";
import { type Answer, tab } from "./tab.tsx";

const joined: Record<string, Answer> = { "POST /api/join": [200, { room: "room-1" }] };
const keptUntil = Date.UTC(2027, 1, 1, 12);
const asleep = (changes: Partial<ReturnType<typeof sleepingView>> = {}) =>
  sleepingView({ name: "IT", speaker: "pairing-1", keptUntil, ...changes });
const guest = { role: "guest", speaker: null } as const;
const ownRoom = { id: "room-2", code: "GHJKMN", turn: 1 };
const it = {
  pairing: "pairing-1",
  name: "IT",
  isWaiting: true,
  room: null,
  sleeping: { id: "room-1", code: "ABCDEF", turn: 2 },
};
const living = { pairing: "pairing-2", name: "Living room", isWaiting: false, room: ownRoom };
const speakers: Answer = [200, { speakers: [it, living] }];
const woken = { pairing: "pairing-1", wakes: { id: "room-1", turn: 2 }, sleeps: null };

type Tab = ReturnType<typeof tab>;

const title = (page: Tab) => page.root.querySelector("h1")?.textContent;
const dialog = (page: Tab) => page.root.querySelector<HTMLDialogElement>("dialog[open]");
const question = (page: Tab) =>
  [dialog(page)?.querySelector("h2"), dialog(page)?.querySelector("p")].map((p) => p?.textContent);
const said = (page: Tab) => page.root.querySelector('.alone [role="alert"]')?.textContent;
const buttons = (page: Tab) => [...page.root.querySelectorAll("button")].map((b) => b.textContent);
const leads = (page: Tab) => [...page.root.querySelectorAll(".lead")].map((p) => p.textContent);
const show = (socket: StandInSocket, changes: Record<string, unknown>) =>
  socket.tell({ type: "room", view: roomView(changes) as never });

/** A page of a sleeping room that the room has shown itself to. */
async function sleeping(view = asleep(), routes: Record<string, Answer> = {}) {
  const page = tab("/r/ABCDEF", { ...joined, ...routes });
  const socket = await page.socket();
  socket.acceptSleeping(view);
  await until(() => page.root.querySelector(".moon") !== null);
  return { page, socket };
}

test("an open room that falls asleep turns into its sleeping page, and back with its activity", async () => {
  const page = tab("/r/ABCDEF", joined);
  const socket = await page.socket();
  const owner = { role: "owner", actions: ["end-room"], name: "IT" };
  socket.accept("person-1", roomView(owner));
  await page.click("End room");
  await until(() => dialog(page) !== null);
  dialog(page)?.querySelector("button")?.focus();
  socket.tell({ type: "sleeping", view: asleep() });
  await until(() => title(page) === "IT is sleeping");
  expect(dialog(page)).toBeNull();
  expect(document.activeElement).toBe(page.root.querySelector("h1"));

  page.button("Wake room")?.focus();
  show(socket, { ...owner, turn: 3 });
  const second = await page.socket(2);
  await until(() => page.root.querySelector(".now") !== null);
  expect(document.activeElement).toBe(page.root.querySelector(".now h1"));
  second.accept("person-1", roomView({ ...owner, turn: 3 }));
  const event = { type: "room-woke", by: "Robin", isMine: false } as const;
  second.tell({
    type: "activity",
    before: null,
    lines: [{ cursor: 7, at: 1, event }],
    hasOlder: false,
  });
  await until(() => page.text().includes("Robin woke the room"));
  expect(page.sockets).toHaveLength(2);
});

test("the owner wakes the room from its page", async () => {
  const { page, socket } = await sleeping(asleep(), {
    "POST /api/rooms": [200, { room: "room-1" }],
  });
  expect(title(page)).toBe("IT is sleeping");
  expect(leads(page)).toEqual(["4 songs are kept until 1 February."]);
  expect(buttons(page)).toEqual(["Wake room", "End room"]);
  await page.click("Wake room");
  await until(() => page.requests.includes("POST /api/rooms"));
  expect(page.bodies.at(-1)).toEqual(woken);
  show(socket, { role: "owner", turn: 3 });
  await until(() => page.root.querySelector(".now") !== null);
  expect(page.requests).not.toContain("GET /api/speakers");
});

test("waking asks first when another speaker of the owner plays", async () => {
  const refused: Answer = [409, { refused: "other-room-open" }];
  const routes = { "POST /api/rooms": refused, "GET /api/speakers": speakers };
  const { page } = await sleeping(asleep(), routes);
  await page.click("Wake room");
  await until(() => dialog(page) !== null);
  expect(question(page)).toEqual([
    "Wake IT?",
    "The room at Living room goes to sleep. Its songs are kept.",
  ]);
  await page.click("Cancel", "dialog");
  await until(() => dialog(page) === null);
  expect(document.activeElement).toBe(page.button("Wake room"));

  await page.click("Wake room");
  await until(() => dialog(page) !== null);
  page.cloud.routes["POST /api/rooms"] = [200, { room: "room-1" }];
  await page.click("Wake IT", "dialog");
  await until(() => dialog(page) === null);
  expect(page.bodies.at(-1)).toEqual({ ...woken, sleeps: { id: "room-2", turn: 1 } });
});

test("a refused waking says why and keeps the button", async () => {
  const { page } = await sleeping(asleep(), {
    "POST /api/rooms": [409, { refused: "service-full" }],
  });
  await page.click("Wake room");
  await until(() => said(page) !== undefined);
  expect(said(page)).toBe("Every room is in use. Try again later, once another room has ended.");
  expect(page.button("Wake room")?.disabled).toBe(false);
  expect(page.button("Wake room")?.getAttribute("aria-disabled")).toBeNull();
});

test("a waking with an expired session asks to sign in", async () => {
  const { page } = await sleeping(asleep(), { "POST /api/rooms": [401] });
  await page.click("Wake room");
  await until(() => page.button("Continue with Google") !== undefined);
});

test("ending a sleeping room asks first and sends the turn it showed", async () => {
  const { page, socket } = await sleeping();
  await page.click("End room");
  expect(question(page)).toEqual([
    "End this room?",
    "Its songs, its activity and its link are gone for good. The next start makes an empty room with a new link.",
  ]);
  expect(socket.actions).toEqual([]);
  await page.click("Cancel", "dialog");
  await until(() => dialog(page) === null);
  expect(document.activeElement).toBe(page.button("End room"));
  await page.click("End room");
  await page.click("End room", "dialog");
  expect(socket.actions).toMatchObject([{ type: "end-room", turn: 2 }]);
});

test("a page that missed a waking closes its question and shows the sleep it finds", async () => {
  const { page, socket } = await sleeping();
  await page.click("End room");
  socket.drop(1011);
  page.clock.advance(1_000);
  (await page.socket(2)).acceptSleeping(asleep({ turn: 4, songs: 1 }));
  await until(() => leads(page)[0] === "1 song is kept until 1 February.");
  expect(dialog(page)).toBeNull();
});

test("a sleeping room that ends before one's eyes says so, and its code is not tried again", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "room-1"]]));
  const page = tab("/r/ABCDEF", joined);
  const socket = await page.socket();
  socket.acceptSleeping(asleep());
  await until(() => title(page) === "IT is sleeping");
  expect(localStorage.getItem("rooms")).toContain('["ABCDEF","room-1","IT"]');
  expect(window.location.pathname).toBe("/r/ABCDEF");
  socket.tell({ type: "room-ended" });
  await until(() => title(page) === "The room has ended");
  expect(page.requests).not.toContain("POST /api/join");
  expect(localStorage.getItem("rooms")).not.toContain("ABCDEF");
});

test("others are told whom to ask, and have no buttons", async () => {
  const { page } = await sleeping(asleep({ ...guest, name: null, songs: 0 }));
  expect(title(page)).toBe("Room ABCDEF is sleeping");
  expect(leads(page)).toEqual(["The room is kept until 1 February.", "Ask Robin to wake it."]);
  expect(buttons(page)).toEqual([]);
});

test("a stranger is told that the room sleeps, and is not asked for another code", async () => {
  const page = tab("/r/ABCDEF", { "POST /api/join": [409, { refused: "room-sleeping" }] });
  await until(() => title(page) === "This room is sleeping");
  expect(leads(page)).toEqual(["Try again when it is awake."]);
  expect(page.root.querySelector("a.to-home")?.textContent).toBe("Home");
  expect(page.field("Room code")).toBeUndefined();
  expect(window.location.pathname).toBe("/r/ABCDEF");
});

test("signing in says how long the name is kept, on Home and in a room", async () => {
  const words =
    "We keep your name and picture so people can see who added a song. They are deleted with the room, at most 30 days after it was last used. We do not keep your email.";
  const home = tab("/", { "GET /api/me": [401] });
  await until(() => home.button("Continue with Google") !== undefined);
  expect(home.text()).toContain(words);
  const room = tab("/r/ABCDEF", { "POST /api/join": [401] });
  await until(() => room.button("Continue with Google") !== undefined);
  expect(room.text()).toContain(words);
});

test("the day a room is kept until is written in English", () => {
  expect(dayOf(keptUntil)).toBe("1 February");
});
