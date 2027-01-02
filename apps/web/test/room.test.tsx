// @vitest-environment happy-dom
import type { LogLine } from "@lmq/protocol/log-line.ts";
import { correction, generate } from "lean-qr";
import { afterEach, expect, test, vi } from "vitest";
import { flowingPath } from "../src/qr-shape.ts";
import { wordsFor } from "../src/wording.ts";
import { play, roomView, type StandInSocket, song, until, video } from "./stand-ins.ts";
import { type Answer, tab } from "./tab.tsx";

const joined: Record<string, Answer> = { "POST /api/join": [200, { room: "room-1" }] };
const link = "https://youtu.be/A1b2C3d4E_5";

afterEach(() => {
  resize(1024);
  document.documentElement.removeAttribute("style");
  vi.restoreAllMocks();
});

type Tab = ReturnType<typeof tab>;
type View = ReturnType<typeof roomView>;

/** A room page that the room has shown itself to. */
async function room(changes: Record<string, unknown> = {}, routes = joined) {
  const page = tab("/r/ABCDEF", routes);
  const socket = await page.socket();
  socket.accept("person-1", roomView(changes));
  await until(() => page.root.querySelector(".now") !== null);
  return { page, socket };
}

const owner = { role: "owner", actions: ["search", "add-song", "end-room"] };

function show(socket: StandInSocket, changes: Record<string, unknown>) {
  socket.tell({ type: "room", view: roomView(changes) as View as never });
}

/** Sends words or a link and answers the lookup's ID. */
async function ask(page: Tab, socket: StandInSocket, text = link) {
  const before = socket.actions.length;
  await page.submit("Add a song", text, "Search");
  await until(() => socket.actions.length > before);
  return socket.actions.at(-1)?.command ?? "";
}

async function found(page: Tab, socket: StandInSocket, videos = [video("My Song")]) {
  const lookup = await ask(page, socket);
  socket.tell({ type: "answer", command: lookup, refused: null });
  socket.tell({ type: "results", lookup, videos });
  await until(() => page.button("Close") !== undefined && rows(page).length === videos.length);
  return lookup;
}

function answerAdd(socket: StandInSocket, refused: string | null = null) {
  const command = socket.actions.filter((each) => each.type === "add-song").at(-1)?.command;
  socket.tell({ type: "answer", command: command ?? "", refused });
}

const one = (page: Tab, selector: string) => page.root.querySelector<HTMLElement>(selector);
const texts = (page: Tab, selector: string) =>
  [...page.root.querySelectorAll(selector)].map((each) => each.textContent);
const rows = (page: Tab) => [...page.root.querySelectorAll(".results li")];
const queue = (page: Tab) => texts(page, ".queue li");
const panel = (page: Tab) => one(page, '.field [role="status"]')?.textContent ?? "";
const warning = (page: Tab) => one(page, '.strip[role="status"]')?.textContent ?? "";
const heading = (page: Tab) => one(page, "h1")?.textContent;
const list = (page: Tab) => one(page, ".list");
const field = (page: Tab) => page.field("Add a song");
const bar = (page: Tab) => one(page, '[role="progressbar"]');
const colour = () => document.documentElement.style.getPropertyValue("--h");
const pressEscape = () =>
  document.activeElement?.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );

test("sign in, open a link, join, paste, add, and see the song waiting", async () => {
  const signedOut = tab("/r/ABCDEF", { "POST /api/join": [401] });
  await until(() => signedOut.button("Continue with Google") !== undefined);
  const form = signedOut.button("Continue with Google")?.closest("form");
  expect(form?.getAttribute("action")).toBe("/auth/google/start");
  expect(form?.querySelector("input")?.getAttribute("name")).toBe("return");
  expect(form?.querySelector("input")?.value).toBe("/r/ABCDEF");

  const page = tab("/r/ABCDEF", joined);
  const socket = await page.socket();
  expect(page.bodies).toEqual([{ code: "ABCDEF" }]);
  expect([socket.room, socket.deliberate]).toEqual(["room-1", true]);
  const theirs = song("Their Song", "Minh", "B1b2C3d4E_5");
  socket.accept("person-1", roomView({ waiting: [theirs] }));

  const lookup = await ask(page, socket);
  expect(socket.actions[0]).toMatchObject({ type: "find", text: link });
  socket.tell({ type: "answer", command: lookup, refused: null });
  socket.tell({ type: "results", lookup, videos: [video("My Song")] });
  await until(() => page.button("Add") !== undefined);
  expect(rows(page)[0]?.textContent).toContain("A Channel, 3:20");

  await page.click("Add");
  page.button("Add")?.click();
  await until(() => page.button("Add")?.getAttribute("aria-disabled") === "true");
  expect(socket.actions.filter((each) => each.type === "add-song")).toHaveLength(1);
  const mine = { ...song("My Song", "Anh"), isMine: true };
  show(socket, { waiting: [theirs, mine], ownWaiting: { count: 1, limit: 5 } });
  answerAdd(socket);

  await until(() => page.button("Added") !== undefined); // the results close a moment later
  expect(rows(page)[0]?.textContent).toContain("Added, 2nd in line");
  expect(page.button("Added")?.getAttribute("aria-disabled")).toBe("true");
  expect(page.button("Added")?.disabled).toBe(false);
  expect(page.button("Add")).toBeUndefined();
  expect(panel(page)).toContain("Added My Song.");
  expect(queue(page)).toEqual([
    "Their SongA Channel, added by Minh",
    "My SongA Channel, added by you",
  ]);
  expect(page.text()).toContain("You have 1 of 5 waiting");

  show(socket, { current: play({ title: "My Song" }), waiting: [theirs] });
  await until(() => !rows(page)[0]?.textContent?.includes("in line"));
  expect(rows(page)[0]?.textContent).toContain("Added");
});

test.each(["Close", "Escape", "a press outside"])("results close with %s", async (way) => {
  const { page, socket } = await room();
  await found(page, socket);
  expect(list(page)?.inert).toBe(true);
  if (way === "Close") await page.click("Close");
  else if (way === "Escape") {
    page.button("Add")?.focus();
    pressEscape();
  } else one(page, "h1")?.click();
  await until(() => rows(page).length === 0);
  expect(field(page)?.value).toBe("");
  expect(list(page)?.inert).toBe(false);
  if (way === "Escape") expect(document.activeElement).toBe(field(page));
});

test("pressing inside the results does not close them", async () => {
  const { page, socket } = await room();
  await found(page, socket);
  one(page, ".results h2")?.click();
  one(page, ".results li")?.click();
  field(page)?.click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(rows(page)).toHaveLength(1);
});

/** A press that begins on one element and ends, as a click, on another. */
function drag(from: Element | null | undefined, to: Element | null) {
  from?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  to?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
}

test("a press that begins in the field or the results does not close them", async () => {
  const { page, socket } = await room();
  await found(page, socket);
  drag(field(page), one(page, "h1"));
  drag(one(page, ".results li"), one(page, "h1"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(rows(page)).toHaveLength(1);
  // The next press is judged by itself, from the keyboard too.
  field(page)?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  field(page)?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  one(page, "h1")?.click();
  await until(() => rows(page).length === 0);
});

test("a press that begins outside closes the results", async () => {
  const { page, socket } = await room();
  await found(page, socket);
  drag(one(page, "h1"), one(page, "h1"));
  await until(() => rows(page).length === 0);
});

test("Escape in the Invite dialog leaves open results alone", async () => {
  const { page, socket } = await room();
  await found(page, socket);
  await page.click("Add");
  await page.click("Close");
  await page.click("Invite");
  await until(() => one(page, "dialog[open]") !== null);
  // A late refusal opens the results behind the dialog.
  answerAdd(socket, "live-stream");
  await until(() => page.button("Close") !== undefined && list(page)?.inert === true);
  one(page, "dialog h2")?.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(list(page)?.inert).toBe(true);
  expect(panel(page)).toContain("Live streams cannot be added.");
});

test("a refused link is explained in the panel", async () => {
  const { page, socket } = await room();
  const status = one(page, '.field [role="status"]');
  expect(status?.textContent).toBe("");
  const command = await ask(page, socket);
  await until(() => panel(page).includes("Searching…"));
  expect(page.button("Close")).toBeDefined();
  socket.tell({ type: "answer", command, refused: "not-a-video-link" });
  await until(() => panel(page).includes("That is not a link to a YouTube video."));
  expect(one(page, '.field [role="status"]')).toBe(status);
});

test("a lookup that fails or finds nothing is explained in the panel", async () => {
  const { page, socket } = await room();
  const first = await ask(page, socket);
  socket.tell({ type: "answer", command: first, refused: null });
  socket.tell({ type: "lookup-failed", lookup: first, reason: "player-failed" });
  await until(() => panel(page).includes("The speaker could not search. Try again."));
  const second = await ask(page, socket);
  socket.tell({ type: "results", lookup: second, videos: [] });
  await until(() => panel(page).includes("Nothing was found."));
});

test("Search is off while a lookup is unanswered, and the field keeps its text", async () => {
  const { page, socket } = await room();
  await ask(page, socket);
  await until(() => page.button("Search")?.getAttribute("aria-disabled") === "true");
  expect(page.button("Search")?.disabled).toBe(false);
  field(page)?.closest("form")?.requestSubmit();
  show(socket, { waiting: [song("Other", "Minh")] });
  await until(() => queue(page).length === 1);
  expect(socket.actions).toHaveLength(1);
  expect(field(page)?.value).toBe(link);
});

test("finding another link replaces the results, typing alone does not", async () => {
  const { page, socket } = await room();
  await found(page, socket);
  const input = field(page);
  if (input == null) throw new Error("No field");
  input.value = "more";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  expect(rows(page)).toHaveLength(1);
  await ask(page, socket);
  await until(() => rows(page).length === 0);
  expect(panel(page)).toContain("Searching…");
});

test("words are sent as typed and ten results can be added one after another", async () => {
  const { page, socket } = await room();
  const videos = Array.from({ length: 10 }, (_, n) => video(`Bài ${n + 1}`, `A1b2C3d4E_${n}`));
  const lookup = await ask(page, socket, "sơn tùng");
  expect(socket.actions[0]).toMatchObject({ type: "find", text: "sơn tùng" });
  socket.tell({ type: "answer", command: lookup, refused: null });
  socket.tell({ type: "results", lookup, videos });
  await until(() => rows(page).length === 10);
  for (const title of ["Bài 1", "Bài 3"]) {
    named(page, `Add ${title}`)?.click();
    await until(() => socket.actions.at(-1)?.type === "add-song");
    answerAdd(socket);
    await until(() => named(page, `Added ${title}`) !== undefined);
  }
  const added = socket.actions.flatMap((each) => (each.type === "add-song" ? [each.videoId] : []));
  expect(added).toEqual(["A1b2C3d4E_0", "A1b2C3d4E_2"]);
  expect(rows(page)).toHaveLength(10);
  expect(named(page, "Added Bài 1")).toBeDefined();
  expect(named(page, "Add Bài 2")).toBeDefined();
});

test("a search without results says that live streams are left out", async () => {
  const { page, socket } = await room();
  const lookup = await ask(page, socket, "lofi radio");
  socket.tell({ type: "answer", command: lookup, refused: null });
  socket.tell({ type: "results", lookup, videos: [] });
  await until(() => panel(page) === "Nothing was found. Live streams are left out.");
  expect(page.button("Close")).toBeDefined();
});

test("a new search replaces the results of the last one", async () => {
  const { page, socket } = await room();
  await found(page, socket, [video("Old One"), video("Old Two", "B1b2C3d4E_5")]);
  const lookup = await ask(page, socket, "something else");
  await until(() => panel(page).includes("Searching…"));
  expect(rows(page)).toEqual([]);
  socket.tell({ type: "answer", command: lookup, refused: null });
  socket.tell({ type: "results", lookup, videos: [video("New One", "C1b2C3d4E_5")] });
  await until(() => rows(page).length === 1);
  expect(page.root.querySelector(".results")?.textContent).not.toContain("Old");
});

/** A screen of which the on-screen keyboard can take a part. */
function screen(height: number) {
  return Object.assign(new EventTarget(), { height, scale: 1 });
}

test("the results are told how much of the screen the keyboard leaves", async () => {
  const seen = screen(800);
  vi.stubGlobal("visualViewport", seen);
  const { page, socket } = await room();
  const height = () => document.documentElement.style.getPropertyValue("--seen");
  expect(height()).toBe("");
  await found(page, socket);
  await until(() => height() === "800px");
  seen.height = 420;
  seen.dispatchEvent(new Event("resize"));
  expect(height()).toBe("420px");
  // Zooming in shows less of the page, but takes none of the screen away.
  Object.assign(seen, { height: 210, scale: 2 });
  seen.dispatchEvent(new Event("resize"));
  expect(height()).toBe("420px");
  await page.click("Close");
  await until(() => height() === "");
  vi.unstubAllGlobals();
});

test("the words about searching", () => {
  expect(wordsFor("search-again")).toBe("Search again, then add the song.");
  expect(wordsFor("too-many-lookups")).toBe("Too many searches. Wait a minute.");
});

test("without a free slot nothing can be searched, until one opens", async () => {
  const full = { ownWaiting: { count: 3, limit: 3 } };
  const { page, socket } = await room(full);
  const search = () => page.button("Search")?.getAttribute("aria-disabled");
  expect(field(page)?.placeholder).toBe("You have 3 songs waiting");
  expect([field(page)?.readOnly, search()]).toEqual([true, "true"]);
  await page.submit("Add a song", link, "Search");
  expect(socket.actions).toEqual([]);
  show(socket, { ownWaiting: { count: 2, limit: 3 } });
  await until(() => field(page)?.readOnly === false);
  expect(search()).toBeNull();
  await ask(page, socket);
  expect(socket.actions).toHaveLength(1);
});

test("the results close by themselves once the check has been seen", async () => {
  const { page, socket } = await room();
  await found(page, socket);
  await page.click("Add");
  page.clock.advance(5000);
  expect(rows(page)).toHaveLength(1); // not before the room has answered
  answerAdd(socket);
  await until(() => page.button("Added") !== undefined);
  page.clock.advance(899);
  await settle();
  expect(rows(page)).toHaveLength(1);
  page.clock.advance(1);
  await until(() => rows(page).length === 0);
  expect(field(page)?.value).toBe("");
});

test("words typed while the results close are kept", async () => {
  const { page, socket } = await room();
  await found(page, socket);
  await page.click("Add");
  answerAdd(socket);
  await until(() => page.button("Added") !== undefined);
  await settle();
  const input = field(page);
  if (input != null) input.value = "the next one";
  page.clock.advance(900);
  await until(() => rows(page).length === 0);
  expect(field(page)?.value).toBe("the next one");
});

test("results stay open for a second song that is refused", async () => {
  const { page, socket } = await room();
  await found(page, socket, [video("One"), video("Two", "B1b2C3d4E_5")]);
  named(page, "Add One")?.click();
  answerAdd(socket);
  await until(() => named(page, "Added One") !== undefined);
  named(page, "Add Two")?.click();
  await until(() => named(page, "Add Two")?.getAttribute("aria-disabled") === "true");
  page.clock.advance(900);
  answerAdd(socket, "already-waiting");
  await until(() => rows(page)[1]?.textContent?.includes("already waiting") === true);
  page.clock.advance(5000);
  await settle();
  expect(rows(page)).toHaveLength(2);
});

test("a slot taken elsewhere turns Add off and the page says why", async () => {
  const { page, socket } = await room({ ownWaiting: { count: 2, limit: 3 } });
  await found(page, socket);
  show(socket, { ownWaiting: { count: 3, limit: 3 } });
  await until(() => panel(page).includes("waiting"));
  expect(page.button("Add")?.getAttribute("aria-disabled")).toBe("true");
  expect(panel(page)).toContain("You have 3 waiting. A slot opens when one plays.");
  page.button("Add")?.click();
  expect(socket.actions.filter((each) => each.type === "add-song")).toEqual([]);
});

test("the song that fills the limit keeps the focus on its button", async () => {
  const { page, socket } = await room({ ownWaiting: { count: 0, limit: 1 } });
  await found(page, socket);
  const button = page.button("Add");
  button?.focus();
  button?.click();
  // The room sends its new view before it answers.
  show(socket, { waiting: [song("My Song", "Anh")], ownWaiting: { count: 1, limit: 1 } });
  await until(() => queue(page).length === 1);
  expect(document.activeElement).toBe(button);
  expect(button?.disabled).toBe(false);
  answerAdd(socket);
  await until(() => button?.title === "Added");
  expect(document.activeElement).toBe(button);
  expect(button?.disabled).toBe(false);
});

test("a refusal at the limit names the room's number", async () => {
  const { page, socket } = await room({ ownWaiting: { count: 2, limit: 3 } });
  await found(page, socket);
  await page.click("Add");
  answerAdd(socket, "limit-reached");
  await until(() => panel(page).includes("You have 3 waiting."));
  expect(page.text()).not.toContain("You have 5 waiting.");
});

test("the words for the limit name no number, which only the room knows", () => {
  expect(wordsFor("limit-reached")).not.toMatch(/\d/);
});

test("too long a search is told to use fewer words", () => {
  expect(wordsFor("search-too-long")).toBe("That is too long. Use fewer words.");
});

test("a refusal shows at its song's row", async () => {
  const { page, socket } = await room();
  await found(page, socket);
  await page.click("Add");
  answerAdd(socket, "already-waiting");
  await until(() => rows(page)[0]?.textContent?.includes("That song is already waiting.") === true);
  expect(panel(page)).toContain("That song is already waiting.");
  expect(panel(page)).not.toContain("Another song");
});

test("a refusal for a song of closed results does not look like one of the new", async () => {
  const { page, socket } = await room();
  await found(page, socket);
  await page.click("Add");
  await page.click("Close");
  await found(page, socket, [video("Newer", "C1b2C3d4E_5")]);
  answerAdd(socket, "live-stream");
  await until(() => panel(page).includes("Another song was not added. Live streams cannot"));
  expect(rows(page)[0]?.textContent).not.toContain("Live streams");
});

test("a queue that had the focus hands it to the field", async () => {
  const { page, socket } = await room(owner);
  await found(page, socket);
  await page.click("Add");
  await page.click("Close");
  queueTab(page).focus();
  answerAdd(socket, "live-stream");
  await until(() => list(page)?.inert === true);
  expect(document.activeElement).toBe(field(page));
});

/** Off for adding, while still able to hold the focus. */
const isOff = (page: Tab) => [
  field(page)?.readOnly,
  field(page)?.getAttribute("aria-disabled"),
  page.button("Search")?.getAttribute("aria-disabled"),
  field(page)?.disabled || page.button("Search")?.disabled,
];

test("adding is not available while the speaker is away or the connection is lost", async () => {
  const { page, socket } = await room({ isSpeakerOnline: false });
  expect(isOff(page)).toEqual([true, "true", "true", false]);
  expect(field(page)?.placeholder).toBe("Not available right now");
  show(socket, {});
  await until(() => field(page)?.readOnly === false);
  expect(isOff(page)).toEqual([false, null, null, false]);
  expect(field(page)?.placeholder).toBe("Search or paste a link");
  expect(field(page)?.type).toBe("text");
  expect(field(page)?.getAttribute("enterkeyhint")).toBe("search");
  expect(field(page)?.hasAttribute("inputmode")).toBe(false);
  socket.drop();
  await until(() => field(page)?.readOnly === true);
  expect(isOff(page)).toEqual([true, "true", "true", false]);
});

test.each(["Add a song", "Search"])("%s keeps the focus when the speaker goes", async (which) => {
  const { page, socket } = await room();
  const input = field(page);
  if (input == null) throw new Error("No field");
  input.value = link;
  const held = which === "Search" ? page.button("Search") : input;
  held?.focus();
  show(socket, { isSpeakerOnline: false });
  await until(() => input.placeholder === "Not available right now");
  expect(document.activeElement).toBe(held);
  expect(isOff(page)[3]).toBe(false);
  input.closest("form")?.requestSubmit();
  page.button("Search")?.click();
  expect(socket.actions).toEqual([]);
});

test("a late refusal opens the panel and the field takes the focus while adding is off", async () => {
  const { page, socket } = await room(owner);
  await found(page, socket);
  await page.click("Add");
  await page.click("Close");
  show(socket, { ...owner, isSpeakerOnline: false });
  await until(() => field(page)?.placeholder === "Not available right now");
  queueTab(page).focus();
  answerAdd(socket, "player-offline");
  await until(() => list(page)?.inert === true);
  expect(document.activeElement).toBe(field(page));
  expect(field(page)?.disabled).toBe(false);
});

test("the current song says what it is and who added it", async () => {
  const { page } = await room({ current: play({ addedBy: null }) });
  expect(heading(page)).toBe("Now Song");
  expect(page.text()).toContain("A Channel, picked automatically");
  expect(one(page, ".haze")?.getAttribute("src")).toContain("mqdefault");
  expect(one(page, ".haze")?.getAttribute("aria-hidden")).toBe("true");
  expect(texts(page, "h1")).toHaveLength(1);
  expect(queueTab(page).getAttribute("aria-selected")).toBe("true");
});

test("progress moves with the song and stands still while starting", async () => {
  const { page, socket } = await room({ current: play() });
  expect(bar(page)?.getAttribute("aria-valuetext")).toBe("0:00 of 3:20");
  page.clock.advance(10_000);
  await until(() => bar(page)?.getAttribute("aria-valuenow") === "10");
  expect(bar(page)?.textContent).toBe("0:103:20");
  expect(bar(page)?.closest('[role="status"]')).toBeNull();

  show(socket, { current: play({ title: "Next", isStarting: true }) });
  await until(() => heading(page) === "Next");
  page.clock.advance(10_000);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(bar(page)?.getAttribute("aria-valuenow")).toBe("0");
  expect(bar(page)?.textContent).toBe("Starting3:20");
});

test("the song is redrawn only while it moves", async () => {
  const { page, socket } = await room();
  const still = page.clock.pending;
  const stops = async (changes: Record<string, unknown>) => {
    show(socket, { current: play({ title: "Moving" }) });
    await until(() => page.clock.pending === still + 1);
    show(socket, changes);
    await until(() => page.clock.pending === still);
  };
  await stops({ current: null });
  await stops({ current: play({ title: "Starting", isStarting: true }) });
  await stops({ current: play({ title: "Moving" }), pausedBecause: "owner" });
  show(socket, { current: play({ title: "Short", durationSeconds: 3 }) });
  await until(() => heading(page) === "Short");
  await until(() => page.clock.pending === still + 1);
  page.clock.advance(5_000);
  await until(() => bar(page)?.getAttribute("aria-valuenow") === "3");
  expect(page.clock.pending).toBe(still);
});

test("progress runs on while the speaker is offline and the connection is lost", async () => {
  const { page, socket } = await room({ current: play() });
  const at = (seconds: string) => () => bar(page)?.getAttribute("aria-valuenow") === seconds;
  show(socket, { current: play(), isSpeakerOnline: false });
  await until(() => warning(page).includes("The speaker is offline"));
  page.clock.advance(10_000);
  await until(at("10"));
  socket.drop();
  await until(() => warning(page).includes("Connection lost"));
  page.clock.advance(10_000);
  await until(at("20"));
  page.clock.advance(600_000);
  await until(at("200")); // never beyond the song's length
});

test("a position measured after now by this clock is not taken back", async () => {
  const { page } = await room({ current: play({ positionSeconds: 10, measuredAt: 5001 }) });
  expect(bar(page)?.getAttribute("aria-valuenow")).toBe("10");
});

test("a song of unknown length shows only the time it has played", async () => {
  const { page } = await room({ current: play({ durationSeconds: null }) });
  expect(bar(page)).toBeNull();
  page.clock.advance(7_000);
  await until(() => one(page, ".time")?.textContent === "0:07");
});

test("the page follows the song's colour and returns to its own", async () => {
  const page = tab("/r/ABCDEF", joined);
  page.cloud.pixels = new Uint8ClampedArray(
    Array.from({ length: 48 * 27 }, () => [200, 30, 30, 255]).flat(),
  );
  const socket = await page.socket();
  socket.accept("person-1", roomView({ current: play() }));
  await until(() => colour() === "28");
  show(socket, { current: null });
  await until(() => colour() === "195");
});

test("a picture that fails leaves an empty box, and the next song gets its own try", async () => {
  const { page, socket } = await room({ current: play() });
  one(page, ".now img.song-picture")?.dispatchEvent(new Event("error"));
  await until(() => one(page, ".now img.song-picture") === null);
  expect(one(page, ".now .song-picture")?.getAttribute("aria-hidden")).toBe("true");
  show(socket, { current: play({ title: "Next", videoId: "C1b2C3d4E_5" }) });
  await until(() => heading(page) === "Next");
  expect(one(page, ".now img.song-picture")?.getAttribute("src")).toContain("C1b2C3d4E_5");
});

test("nothing playing asks for a song, not for the first one", async () => {
  const { page } = await room();
  expect(heading(page)).toBe("Pick a song");
  expect(page.text()).toContain("The speaker is ready. Whatever you add plays right away.");
  expect(page.text()).toContain("Add a song. Similar ones follow.");
  expect(page.text()).not.toContain("first song");
});

test("the speaker is called ready only while connected", async () => {
  const { page, socket } = await room();
  socket.drop();
  await until(() => warning(page).includes("Connection lost"));
  expect(page.text()).not.toContain("The speaker is ready.");
});

test("one warning at a time: a lost connection, then the speaker, then failures", async () => {
  const { page, socket } = await room({ isSpeakerOnline: false, pausedBecause: "failures" });
  expect(warning(page)).toContain("The speaker is offline");
  expect(warning(page)).toContain("You can add songs again once the speaker is back.");
  expect(warning(page)).not.toContain("3 songs");
  expect(heading(page)).toBe("The music has stopped");
  expect(page.text()).not.toContain("The speaker is ready.");
  const strip = one(page, '.strip[role="status"]');
  socket.drop();
  await until(() => warning(page).includes("Connection lost"));
  expect(warning(page)).toContain("Reconnecting. The music is not affected.");
  expect(warning(page)).not.toContain("offline");
  expect(one(page, '.strip[role="status"]')).toBe(strip);
});

test("with the speaker offline, nothing playing shows only its heading", async () => {
  const endsAt = new Date(2027, 0, 2, 18, 40).getTime();
  const { page } = await room({ ...owner, isSpeakerOnline: false, endsAt });
  expect(heading(page)).toBe("Pick a song");
  expect(page.text()).not.toContain("The speaker is ready.");
  expect(warning(page)).toContain(
    "Check that its computer is on and connected. The room falls asleep ",
  );
});

test("with the speaker offline, only a song that plays may keep playing", async () => {
  const { page, socket } = await room({ isSpeakerOnline: false, current: play() });
  expect(warning(page)).toContain("This song may keep playing. You can add songs again");
  show(socket, { isSpeakerOnline: false });
  await until(() => !warning(page).includes("may keep playing"));
  expect(warning(page)).toContain("You can add songs again once the speaker is back.");
});

test("songs that wait for an offline speaker say so", async () => {
  const waiting = [song("Their Song", "Minh", "B1b2C3d4E_5")];
  const { page, socket } = await room({ isSpeakerOnline: false, waiting });
  expect(heading(page)).toBe("Waiting for the speaker");
  show(socket, { isSpeakerOnline: false, waiting, pausedBecause: "owner" });
  await until(() => heading(page) === "The music is paused");
  show(socket, { waiting });
  await until(() => heading(page) === "Pick a song");
});

test("the owner reads when the room falls asleep, a guest does not", async () => {
  const endsAt = Date.now() + 3 * 24 * 60 * 60_000;
  const clock = { hour: "numeric", minute: "2-digit" } as const;
  const day = new Intl.DateTimeFormat("en", { weekday: "long" }).format(endsAt);
  const time = `on ${day} at ${new Intl.DateTimeFormat(undefined, clock).format(endsAt)}`;
  const away = { isSpeakerOnline: false, endsAt };
  const { page: theirs } = await room({ ...owner, ...away });
  expect(warning(theirs)).toContain(`The room falls asleep ${time} if it stays away.`);
  const { page: guests } = await room(away);
  expect(warning(guests)).toContain("You can add songs again once the speaker is back.");
  expect(warning(guests)).not.toContain(time);
});

test("after three failures the owner is told to check the player and resume", async () => {
  const { page, socket } = await room({ ...owner, pausedBecause: "failures" });
  expect(warning(page)).toContain("3 songs in a row would not play");
  expect(warning(page)).toContain(
    "Check the player on the speaker's computer, then resume. Waiting songs are kept.",
  );
  show(socket, { pausedBecause: "failures" });
  await until(() => warning(page).includes("Waiting songs are kept, and you can still add more."));
});

test("a very long title stays text and stays whole for a screen reader", async () => {
  const title = `${"Một bài hát rất dài 🎵 <b>".repeat(20)}`.slice(0, 300);
  // Short IDs: the stand-ins make them from the title, and a room's are never that long.
  const current = { ...play({ title }), entry: "now", play: "play-1" };
  const waiting = [{ ...song(title, "Minh"), entry: "next" }];
  const { page } = await room({ current, waiting });
  expect(heading(page)).toBe(title);
  expect(queue(page)[0]).toContain(title);
  expect(one(page, "b")).toBeNull();
});

test("a title with markup is shown as text", async () => {
  const title = "<img src=x onerror=alert(1)>";
  const { page } = await room({ waiting: [song(title, null)] });
  expect(queue(page)[0]).toContain(title);
  expect(page.root.querySelector('img[src="x"]')).toBeNull();
});

test("controls that do not work yet are absent", async () => {
  const actions = [
    "search",
    "add-song",
    "remove-any-song",
    "skip-directly",
    "vote",
    "move-song",
    "control-playback",
    "switch-auto-queue",
    "end-room",
  ];
  const waiting = [{ ...song("Theirs", "Minh"), canRemove: true }];
  const { page } = await room({ role: "owner", actions, current: play(), waiting });
  const names = [...page.root.querySelectorAll("button, input")].map(
    (each) => each.getAttribute("aria-label") ?? each.textContent,
  );
  for (const absent of ["Unpair"]) {
    expect(names.filter((name) => name?.includes(absent))).toEqual([]);
  }
});

test("the owner ends the room after confirming, and can try again when refused", async () => {
  const { page, socket } = await room(owner);
  const opener = page.button("End room");
  await page.click("End room");
  await until(() => one(page, "dialog[open]") !== null);
  expect(one(page, "dialog[open]")?.textContent).toContain(
    "The music stops and the room is removed for everyone. Waiting songs are lost.",
  );
  expect(socket.actions).toEqual([]);
  await page.click("End room", "dialog");
  const buttons = () => [...page.root.querySelectorAll("dialog[open] button")];
  await until(() => buttons().every((each) => each.getAttribute("aria-disabled") === "true"));
  await page.click("Keep the room", "dialog");
  expect(one(page, "dialog[open]")).not.toBeNull();
  const command = socket.actions[0]?.command ?? "";
  socket.tell({ type: "answer", command, refused: "try-again" });
  await until(() => one(page, "dialog[open]")?.textContent?.includes("went wrong") === true);
  expect(panel(page)).toBe("");
  await page.click("Keep the room", "dialog");
  await until(() => one(page, "dialog[open]") === null);
  expect(document.activeElement).toBe(opener);
  await page.click("End room");
  await until(() => one(page, "dialog[open]") !== null);
  expect(one(page, "dialog[open]")?.textContent).not.toContain("went wrong");
  await page.click("End room", "dialog");
  expect(socket.actions).toHaveLength(2);
});

/** A button by the name a screen reader gives it. */
const named = (page: Tab, name: string) =>
  [...page.root.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name,
  );
/** Its name, its tooltip and whether it shows an icon. */
const iconOf = (page: Tab, name: string) => {
  const button = named(page, name);
  return [
    button !== undefined,
    button?.getAttribute("title"),
    button?.querySelector("svg") != null,
  ];
};

test("icon buttons keep their names", async () => {
  const { page, socket } = await room(owner);
  expect(iconOf(page, "Search")).toEqual([true, "Search", true]);
  // These open to show their words, so they need no tooltip.
  expect(iconOf(page, "Invite")).toEqual([true, null, true]);
  expect(iconOf(page, "End room")).toEqual([true, null, true]);
  expect(page.text()).not.toContain("Done for today?");
  await ask(page, socket);
  const lookup = socket.actions.at(-1)?.command ?? "";
  socket.tell({ type: "answer", command: lookup, refused: null });
  socket.tell({ type: "results", lookup, videos: [video("My Song")] });
  await until(() => rows(page).length === 1);
  expect(iconOf(page, "Close")).toEqual([true, "Close", true]);
  expect(iconOf(page, "Add My Song")).toEqual([true, "Add", true]);
  named(page, "Add My Song")?.click();
  await until(() => socket.actions.at(-1)?.type === "add-song");
  answerAdd(socket);
  await until(() => named(page, "Added My Song") !== undefined);
  expect(iconOf(page, "Added My Song")).toEqual([true, "Added", true]);
});

test("the words of an opening button are not read twice", async () => {
  const { page } = await room();
  const button = named(page, "Invite");
  expect(button?.getAttribute("aria-label")).toBe("Invite");
  expect(button?.querySelector('[aria-hidden="true"]:not(svg)')?.textContent).toBe("Invite");
});

test("Invite shows the code and copies the link", async () => {
  const { page } = await room();
  expect(page.button("Copy link")).toBeUndefined();
  await page.click("Invite");
  await until(() => page.button("Copy link") !== undefined);
  expect(one(page, "dialog[open]")?.textContent).toContain("ABCDEF");
  const image = one(page, '[role="img"][aria-label="QR code with the invite link"]');
  const invite = `${window.location.origin}/r/ABCDEF`;
  const code = generate(invite, { minCorrectionLevel: correction.Q });
  const drawing = flowingPath(code.size, (x, y) => code.get(x, y));
  expect(image?.querySelector("path")?.getAttribute("d")).toBe(drawing);
  // Without its three corner marks no phone finds the code.
  const at = (selector: string) =>
    [...(image?.querySelectorAll(selector) ?? [])].map((each) =>
      ["x", "y", "width"].map((name) => Number(each.getAttribute(name))),
    );
  const far = code.size - 7;
  const corners = [
    [0, 0],
    [far, 0],
    [0, far],
  ] as const;
  expect(at("rect.qr-ring")).toEqual(corners.map(([x, y]) => [x + 0.5, y + 0.5, 6]));
  expect(at("rect:not(.qr-ring)")).toEqual(corners.map(([x, y]) => [x + 2, y + 2, 3]));
  expect(image?.querySelector("circle")?.getAttribute("cx")).toBe(String(code.size / 2));
  await page.click("Copy link");
  await until(() => page.text().includes("Link copied."));
  expect(page.copied).toEqual([`${window.location.origin}/r/ABCDEF`]);
  await page.click("Close");
  await until(() => one(page, "dialog[open]") === null);
  expect(document.activeElement).toBe(page.button("Invite"));
});

test("one press on Invite closes the results and opens the dialog", async () => {
  const { page, socket } = await room();
  await found(page, socket);
  await page.click("Invite");
  await until(() => one(page, "dialog[open]") !== null && rows(page).length === 0);
  one(page, "dialog h2")?.click();
  expect(one(page, "dialog[open]")).not.toBeNull();
});

test("a link that cannot be copied is shown as text", async () => {
  const page = tab("/r/ABCDEF", joined, { isCopyRefused: true });
  const socket = await page.socket();
  socket.accept();
  const invite = `${window.location.origin}/r/ABCDEF`;
  await page.click("Invite");
  await until(() => page.button("Copy link") !== undefined);
  expect(page.text()).not.toContain(invite);
  await page.click("Copy link");
  await until(() => page.text().includes(invite));
});

test("new songs pop in and moved ones slide, unless motion is reduced", async () => {
  const animate = vi.spyOn(HTMLElement.prototype, "animate");
  const tops = vi.spyOn(HTMLElement.prototype, "offsetTop", "get");
  tops.mockImplementation(function (this: HTMLElement) {
    return [...(this.parentElement?.children ?? [])].indexOf(this) * 80;
  });
  const first = song("First", "Minh");
  const second = song("Second", "Minh");
  const { page, socket } = await room({ waiting: [first] });
  expect(animate).not.toHaveBeenCalled();
  show(socket, { waiting: [second, first] });
  await until(() => queue(page).length === 2);
  await until(() => animate.mock.calls.length === 2);
  expect(animate.mock.calls.map(([frames]) => JSON.stringify(frames))).toEqual([
    expect.stringContaining("scale(0.9)"),
    expect.stringContaining("translateY(-80px)"),
  ]);
  expect(animate.mock.calls[0]?.[1]).toMatchObject({ duration: 350 });

  animate.mockClear();
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  show(socket, { waiting: [first] });
  await until(() => queue(page).length === 1);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(animate).not.toHaveBeenCalled();
});

const arranging = {
  role: "owner",
  actions: ["search", "add-song", "remove-any-song", "move-song", "end-room"],
};
/** A waiting song the person may remove. */
const mayGo = (title: string, addedBy: string | null = "Minh") => ({
  ...song(title, addedBy),
  canRemove: true,
});
const [alpha, beta, gamma] = [mayGo("Alpha"), mayGo("Beta"), mayGo("Gamma")];
const three = [alpha, beta, gamma];
const sent = (socket: StandInSocket) =>
  socket.actions.filter((each) => each.type === "remove-song" || each.type === "move-song");
const names = (page: Tab, inside = ".queue button") =>
  [...page.root.querySelectorAll(inside)].map((each) => each.getAttribute("aria-label"));
const queueStatus = (page: Tab) => one(page, '.list section [role="status"]');
const said = (page: Tab) => queueStatus(page)?.textContent ?? "";
const off = (page: Tab, name: string) => named(page, name)?.getAttribute("aria-disabled");
const focused = () => document.activeElement?.getAttribute("aria-label");

/** Focuses and presses, as a keyboard does, and answers the command the page sent. */
async function press(page: Tab, socket: StandInSocket, name: string) {
  const before = sent(socket).length;
  named(page, name)?.focus();
  named(page, name)?.click();
  await until(() => sent(socket).length > before);
  return sent(socket).at(-1)?.command ?? "";
}

function reply(socket: StandInSocket, command: string, refused: string | null = null) {
  socket.tell({ type: "answer", command, refused });
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test("a guest can remove only what the room says", async () => {
  const { page } = await room({ waiting: [mayGo("Mine", "Anh"), song("Theirs", "Minh")] });
  expect(names(page)).toEqual(["Remove Mine"]);
  expect(iconOf(page, "Remove Mine")).toEqual([true, "Remove", true]);
});

test("removing sends the entry, and the focus goes to the next song", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  const status = queueStatus(page);
  expect(status?.textContent).toBe("");
  const command = await press(page, socket, "Remove Beta");
  expect(sent(socket)).toMatchObject([{ type: "remove-song", entry: "entry-Beta" }]);
  show(socket, { ...arranging, waiting: [alpha, gamma] });
  reply(socket, command);
  await until(() => said(page) === "Removed Beta.");
  expect(focused()).toBe("Remove Gamma");
  expect(queueStatus(page)).toBe(status);
  expect(status?.querySelector("p")?.className).toBe("spoken");
});

test("an answer before the new view says the same and keeps the focus", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  const removal = await press(page, socket, "Remove Alpha");
  reply(socket, removal);
  await settle();
  expect(said(page)).toBe(""); // the song is still shown
  show(socket, { ...arranging, waiting: [beta, gamma] });
  await until(() => said(page) === "Removed Alpha.");
  expect(focused()).toBe("Remove Beta");

  const move = await press(page, socket, "Move Gamma up");
  reply(socket, move);
  await settle();
  expect(said(page)).toBe(""); // not the old place
  show(socket, { ...arranging, waiting: [gamma, beta] });
  await until(() => said(page) === "Gamma, now 1st in line.");
  expect(focused()).toBe("Move Gamma up");
});

test("what was said does not change when the queue changes later", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  const command = await press(page, socket, "Move Gamma up");
  show(socket, { ...arranging, waiting: [alpha, gamma, beta] });
  reply(socket, command);
  await until(() => said(page) === "Gamma, now 2nd in line.");
  show(socket, { ...arranging, waiting: [gamma, beta] });
  await until(() => queue(page).length === 2);
  expect(said(page)).toBe("Gamma, now 2nd in line.");
});

test("removing the last song puts the focus on the heading", async () => {
  const { page, socket } = await room({ ...arranging, waiting: [alpha] });
  const command = await press(page, socket, "Remove Alpha");
  show(socket, arranging);
  reply(socket, command);
  await until(() => said(page) === "Removed Alpha.");
  expect(document.activeElement).toBe(queueTab(page));
});

test("the owner moves a song with the arrows, and the focus stays on the arrow", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  const command = await press(page, socket, "Move Gamma up");
  expect(sent(socket)).toMatchObject([{ type: "move-song", entry: "entry-Gamma", toIndex: 1 }]);
  const arrow = document.activeElement;
  show(socket, { ...arranging, waiting: [alpha, gamma, beta] });
  reply(socket, command);
  await until(() => said(page) === "Gamma, now 2nd in line.");
  expect(document.activeElement).toBe(arrow);
  await press(page, socket, "Move Gamma down");
  expect(sent(socket).at(-1)).toMatchObject({ entry: "entry-Gamma", toIndex: 2 });
});

test("a second press before the answer sends nothing", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  await press(page, socket, "Move Gamma up");
  await until(() => off(page, "Move Beta up") === "true");
  named(page, "Move Gamma up")?.click();
  named(page, "Move Beta up")?.click();
  named(page, "Remove Alpha")?.click();
  named(page, "Remove Alpha")?.click();
  expect(sent(socket).map((each) => each.type)).toEqual(["move-song", "remove-song"]);
});

test("the first song cannot go up nor the last down, and a lone song has no arrows", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  expect(names(page)).toEqual(
    ["Alpha", "Beta", "Gamma"].flatMap((title) => [
      `Move ${title} up`,
      `Move ${title} down`,
      `Remove ${title}`,
    ]),
  );
  expect(iconOf(page, "Move Alpha up")).toEqual([true, "Move up", true]);
  expect(iconOf(page, "Move Alpha down")).toEqual([true, "Move down", true]);
  expect([off(page, "Move Alpha up"), off(page, "Move Gamma down")]).toEqual(["true", "true"]);
  expect([off(page, "Move Alpha down"), off(page, "Move Gamma up")]).toEqual([null, null]);
  named(page, "Move Alpha up")?.click();
  named(page, "Move Gamma down")?.click();
  expect(sent(socket)).toEqual([]);
  show(socket, { ...arranging, waiting: [alpha] });
  await until(() => queue(page).length === 1);
  expect(names(page)).toEqual(["Remove Alpha"]);
});

test("an automatic song has no arrows", async () => {
  // The room keeps at most one, and only when nobody's song waits. The page need not know that.
  const { page } = await room({ ...arranging, waiting: [mayGo("Alpha"), mayGo("Picked", null)] });
  expect(names(page)).toEqual([
    "Move Alpha up",
    "Move Alpha down",
    "Remove Alpha",
    "Remove Picked",
  ]);
});

test.each([
  ["not-waiting", "That song is no longer waiting."],
  ["auto-pick", "Automatic songs cannot be moved."],
])("a refused move says %s above the queue", async (reason, words) => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  const command = await press(page, socket, "Move Beta up");
  reply(socket, command, reason);
  await until(() => said(page) === words);
  expect(queueStatus(page)?.querySelector("p")?.className).toBe("refused");
});

test("a song that has just started is said to be no longer waiting", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  const command = await press(page, socket, "Remove Alpha");
  show(socket, { ...arranging, current: play({ title: "Alpha" }), waiting: [beta, gamma] });
  reply(socket, command, "not-waiting");
  await until(() => said(page) === "That song is no longer waiting.");
  expect(rows(page)).toEqual([]);
  expect(panel(page)).toBe("");
  expect(page.button("Close")).toBeUndefined();
  expect(list(page)?.inert).toBe(false);
  expect(focused()).toBe("Remove Beta");
  // It goes with the next action.
  await press(page, socket, "Remove Beta");
  await until(() => said(page) === "");
});

test("the focus stays in the list when someone else removes the row", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  named(page, "Move Beta down")?.focus();
  show(socket, { ...arranging, waiting: [alpha, gamma] });
  await until(() => queue(page).length === 2);
  expect(focused()).toBe("Move Gamma down");
  // The row at the end has gone, so the focus goes to the new last one.
  show(socket, { ...arranging, waiting: [beta, alpha] });
  await until(() => queue(page)[0]?.startsWith("Beta") === true);
  expect(focused()).toBe("Move Alpha down");
  // A lone song has no arrows.
  show(socket, { ...arranging, waiting: [alpha] });
  await until(() => queue(page).length === 1);
  expect(document.activeElement).toBe(queueTab(page));
});

test("a focus outside the queue is left where it is", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  page.button("Invite")?.focus();
  show(socket, { ...arranging, waiting: [beta] });
  await until(() => queue(page).length === 1);
  expect(document.activeElement).toBe(page.button("Invite"));
});

test("the queue cannot be arranged while the connection is lost", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  const all = () => [...page.root.querySelectorAll(".queue button")];
  const offCount = () => all().filter((each) => each.getAttribute("aria-disabled") === "true");
  show(socket, { ...arranging, waiting: three, isSpeakerOnline: false });
  await until(() => warning(page).includes("The speaker is offline"));
  expect(offCount()).toHaveLength(2); // the two ends
  socket.drop();
  await until(() => offCount().length === 9);
  expect(all().some((each) => (each as HTMLButtonElement).disabled)).toBe(false);
  for (const each of all()) (each as HTMLButtonElement).click();
  page.clock.advance(1_000);
  const next = await page.socket(2);
  next.accept("person-1", roomView({ ...arranging, waiting: three }));
  await until(() => offCount().length === 2);
  expect(sent(next)).toEqual([]);
});

let clickedMs = 0;

/**
 * A click as a browser reports it: `detail` counts a quick series, and is 0 for a key. A touch
 * screen may count every tap 1, so only the time since the last one tells a quick second tap.
 */
function clicked(
  page: Tab,
  name: string,
  detail: number,
  afterMs = detail > 1 ? 100 : 1_000,
  clientX = 0,
) {
  clickedMs += afterMs;
  const event = new MouseEvent("click", { bubbles: true, detail, clientX });
  Object.defineProperty(event, "timeStamp", { value: clickedMs });
  named(page, name)?.dispatchEvent(event);
}

test("a quick second click does not remove the song that moved under the pointer", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  clicked(page, "Remove Beta", 1);
  show(socket, { ...arranging, waiting: [alpha, gamma] });
  await until(() => queue(page).length === 2);
  reply(socket, sent(socket)[0]?.command ?? "");
  clicked(page, "Remove Gamma", 2);
  clicked(page, "Remove Gamma", 3);
  expect(sent(socket)).toMatchObject([{ entry: "entry-Beta" }]);
  clicked(page, "Remove Gamma", 1);
  expect(sent(socket)).toMatchObject([{ entry: "entry-Beta" }, { entry: "entry-Gamma" }]);
});

test("a quick second click on an arrow does not move the displaced song back", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  clicked(page, "Move Gamma up", 1);
  show(socket, { ...arranging, waiting: [alpha, gamma, beta] });
  reply(socket, sent(socket)[0]?.command ?? "");
  await until(() => said(page) === "Gamma, now 2nd in line.");
  // Beta's arrow is now where Gamma's was.
  clicked(page, "Move Beta up", 2);
  expect(sent(socket)).toHaveLength(1);
});

test("key presses one after another all count", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  clicked(page, "Move Gamma up", 0);
  show(socket, { ...arranging, waiting: [alpha, gamma, beta] });
  reply(socket, sent(socket)[0]?.command ?? "");
  await until(() => off(page, "Move Gamma up") === null);
  clicked(page, "Move Gamma up", 0);
  clicked(page, "Remove Alpha", 0);
  clicked(page, "Remove Beta", 0);
  expect(sent(socket)).toHaveLength(4);
});

/** A key going down on the focused button. Unless the page stops it, a browser presses the button. */
function keyDown(key: string, repeat: boolean) {
  const button = document.activeElement as HTMLButtonElement;
  const event = new KeyboardEvent("keydown", { key, repeat, bubbles: true, cancelable: true });
  const isAllowed = button.dispatchEvent(event);
  if (isAllowed && key === "Enter") button.click();
  return isAllowed;
}

test("holding Enter on Remove removes one song", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  named(page, "Remove Alpha")?.focus();
  keyDown("Enter", false);
  await until(() => sent(socket).length === 1);
  show(socket, { ...arranging, waiting: [beta, gamma] });
  reply(socket, sent(socket)[0]?.command ?? "");
  await until(() => focused() === "Remove Beta");
  keyDown("Enter", true);
  keyDown("Enter", true);
  expect(sent(socket)).toHaveLength(1);
});

test("a held key presses a row's button once, and a held Tab still moves on", async () => {
  const { page } = await room({ ...arranging, waiting: three });
  for (const name of ["Move Beta up", "Move Beta down", "Remove Beta"]) {
    named(page, name)?.focus();
    expect([keyDown("Enter", true), keyDown(" ", true)]).toEqual([false, false]);
    expect([keyDown(" ", false), keyDown("Tab", true)]).toEqual([true, true]);
  }
});

test("an accepted removal does not take back the refusal of an earlier one", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  const first = await press(page, socket, "Remove Alpha");
  const second = await press(page, socket, "Remove Beta");
  show(socket, { ...arranging, waiting: [gamma] });
  reply(socket, first, "not-waiting");
  await until(() => said(page) === "That song is no longer waiting.");
  reply(socket, second);
  await until(() => said(page).includes("Removed Beta."));
  const lines = [...(queueStatus(page)?.querySelectorAll("p") ?? [])];
  expect(lines.map((line) => [line.className, line.textContent])).toEqual([
    ["refused", "That song is no longer waiting."],
    ["spoken", "Removed Beta."],
  ]);
  // The next action takes the refusal with it.
  await press(page, socket, "Remove Gamma");
  await until(() => said(page) === "");
});

test.each([
  ["the next one further on", ["mine", "theirs", "mine", "theirs"], 0, "Remove 3"],
  ["the nearest one before", ["mine", "theirs", "mine", "theirs", "mine"], 4, "Remove 3"],
  ["the nearest, not the first", ["mine", "mine", "theirs", "mine", "theirs"], 3, "Remove 2"],
])("after a removal the focus goes to %s", async (_, owners, gone, expected) => {
  const waiting = owners.map((whose, at) =>
    whose === "mine" ? mayGo(`${at + 1}`, "Anh") : song(`${at + 1}`, "Minh"),
  );
  const { page, socket } = await room({ waiting });
  const command = await press(page, socket, `Remove ${gone + 1}`);
  show(socket, { waiting: waiting.toSpliced(gone, 1) });
  reply(socket, command);
  await until(() => said(page) === `Removed ${gone + 1}.`);
  expect(focused()).toBe(expected);
});

test("the heading and what the search says stay above the rows together", async () => {
  const heights: (() => void)[] = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(measure: () => void) {
        heights.push(measure);
      }
      observe() {}
      disconnect() {}
    },
  );
  let height = 90;
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => height);
  const { page, socket } = await room({ ownWaiting: { count: 4, limit: 5 } });
  const status = one(page, '.field [role="status"]');
  await found(page, socket);
  show(socket, { ownWaiting: { count: 5, limit: 5 } });
  await until(() => status?.textContent?.includes("waiting") === true);
  const top = one(page, ".results .stays");
  expect(top?.querySelector(".head h2")).not.toBeNull();
  expect(top?.querySelector('[role="status"]')).toBe(status);
  expect(status?.textContent).toContain("You have 5 waiting.");
  const padding = () => one(page, ".results")?.style.scrollPaddingTop;
  await until(() => heights.length > 0);
  heights.at(-1)?.();
  expect(padding()).toBe("130px");
  height = 130; // the line has wrapped
  heights.at(-1)?.();
  expect(padding()).toBe("170px");
  await page.click("Close");
  await until(() => rows(page).length === 0);
  expect(one(page, '.field [role="status"]')).toBe(status);
  expect(status?.closest(".field")?.lastElementChild?.getAttribute("style") ?? "").toBe("");
  vi.unstubAllGlobals();
});

/** An owner as the room describes them, with the controls of playback. */
const dj = {
  role: "owner",
  actions: ["search", "add-song", "skip-directly", "control-playback", "end-room"],
};
const first = { ...play(), play: "play-1" };
const second = { ...play({ title: "Next Song" }), play: "play-2" };
const next = song("Waiting Song", "Minh");
const slider = (page: Tab) => one(page, 'input[aria-label="Volume"]') as HTMLInputElement | null;
const playbackStatus = (page: Tab) => one(page, '.now [role="status"]');
const controlNames = (page: Tab) =>
  [...page.root.querySelectorAll(".now button, .now input")].map((each) =>
    each.getAttribute("aria-label"),
  );

/** A move of the slider that is let go, or one step with an arrow key. */
function slide(page: Tab, value: number) {
  const input = slider(page);
  if (input === null) throw new Error("No slider");
  input.value = `${value}`;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

async function pressed(page: Tab, socket: StandInSocket, name: string) {
  const before = socket.actions.length;
  await until(() => off(page, name) === null);
  named(page, name)?.click();
  await until(() => socket.actions.length > before);
  return socket.actions.at(-1);
}

test("the owner pauses and resumes, naming the play on the page", async () => {
  const { page, socket } = await room({ ...dj, current: first });
  const button = named(page, "Pause");
  expect(button?.title).toBe("Pause");
  button?.focus();
  const pause = await pressed(page, socket, "Pause");
  expect(pause).toMatchObject({ type: "pause-room", play: "play-1" });
  show(socket, { ...dj, current: first, pausedBecause: "owner" });
  reply(socket, pause?.command ?? "");
  await until(() => named(page, "Resume") !== undefined);
  expect(named(page, "Resume")).toBe(button);
  expect(button?.title).toBe("Resume");
  expect(document.activeElement).toBe(button);
  expect(one(page, ".now")?.classList.contains("is-still")).toBe(true);
  const resume = await pressed(page, socket, "Resume");
  expect(resume).toMatchObject({ type: "resume-room", play: "play-1" });
});

test("a quick second click or a held key on Skip skips one song", async () => {
  const { page, socket } = await room({ ...dj, current: first });
  clicked(page, "Skip", 1);
  show(socket, { ...dj, current: second });
  await until(() => heading(page) === "Next Song");
  reply(socket, socket.actions[0]?.command ?? "");
  clicked(page, "Skip", 2);
  expect(socket.actions).toMatchObject([{ type: "skip-song", play: "play-1" }]);

  named(page, "Skip")?.focus();
  keyDown("Enter", false);
  show(socket, { ...dj, current: first });
  await until(() => heading(page) === "Now Song");
  reply(socket, socket.actions[1]?.command ?? "");
  await until(() => off(page, "Skip") === null);
  expect([keyDown("Enter", true), keyDown(" ", true)]).toEqual([false, false]);
  expect(socket.actions.map((each) => each.type)).toEqual(["skip-song", "skip-song"]);
});

test("a skip while paused leaves the music paused, and Resume is offered", async () => {
  const { page, socket } = await room({ ...dj, current: first, pausedBecause: "owner" });
  const button = named(page, "Resume");
  button?.focus();
  show(socket, { ...dj, pausedBecause: "owner", waiting: [next] });
  await until(() => heading(page) === "The music is paused");
  expect(page.text()).toContain("Resume starts the next waiting song.");
  expect(named(page, "Resume")).toBe(button);
  expect(document.activeElement).toBe(button);
  expect(controlNames(page)).toEqual(["Resume"]);
  const resume = await pressed(page, socket, "Resume");
  expect(resume).toMatchObject({ type: "resume-room", play: null });
  show(socket, { ...dj, pausedBecause: "owner" });
  await until(() => page.text().includes("Resume, and whatever is added plays right away."));
});

test("nothing playing and not paused has no playback controls", async () => {
  const { page } = await room(dj);
  expect(controlNames(page)).toEqual([]);
});

test("after three failures the owner can resume", async () => {
  const { page, socket } = await room({ ...dj, pausedBecause: "failures", waiting: [next] });
  expect(heading(page)).toBe("The music has stopped");
  expect(page.text()).toContain("Resume starts the next waiting song.");
  expect(controlNames(page)).toEqual(["Resume"]);
  const resume = await pressed(page, socket, "Resume");
  expect(resume).toMatchObject({ type: "resume-room", play: null });
});

test("a guest sees that the music is paused and has no controls", async () => {
  const { page, socket } = await room({ current: first, pausedBecause: "owner" });
  expect(bar(page)?.getAttribute("aria-valuetext")).toContain("paused by the owner");
  // No playback controls. A vote can be started while the music is paused.
  expect(controlNames(page)).toEqual(["Vote to skip"]);
  show(socket, { pausedBecause: "owner", waiting: [next] });
  await until(() => heading(page) === "The music is paused");
  expect(page.text()).toContain("The owner can start it again.");
  show(socket, { pausedBecause: "failures" });
  await until(() => heading(page) === "The music has stopped");
  expect(page.text()).toContain("The owner can start it again.");
  expect(controlNames(page)).toEqual([]);
});

test("the volume is sent once after the slider rests, and does not jump back meanwhile", async () => {
  const { page, socket } = await room({ ...dj, current: first, volume: 80 });
  expect(slider(page)?.value).toBe("80");
  slide(page, 60);
  page.clock.advance(100);
  slide(page, 55);
  page.clock.advance(100);
  slide(page, 50);
  show(socket, { ...dj, current: first, volume: 70, waiting: [next] });
  await until(() => queue(page).length === 1);
  expect(slider(page)?.value).toBe("50");
  page.clock.advance(299);
  expect(socket.actions).toEqual([]);
  page.clock.advance(1);
  expect(socket.actions).toMatchObject([{ type: "set-volume", percent: 50 }]);
  show(socket, { ...dj, current: first, volume: 70 });
  await until(() => queue(page).length === 0);
  expect(slider(page)?.value).toBe("50");
  show(socket, { ...dj, current: first, volume: 50 });
  reply(socket, socket.actions[0]?.command ?? "");
  show(socket, { ...dj, current: first, volume: 20 });
  await until(() => slider(page)?.value === "20");
  expect(socket.actions).toHaveLength(1);
});

test("a volume changed on another page moves the slider", async () => {
  const { page, socket } = await room({ ...dj, current: first, volume: 80 });
  show(socket, { ...dj, current: first, volume: 30 });
  await until(() => slider(page)?.value === "30");
  expect(socket.actions).toEqual([]);
});

test("a slider dragged back to where it was follows the room again", async () => {
  const { page, socket } = await room({ ...dj, current: first, volume: 80 });
  const input = slider(page);
  if (input === null) throw new Error("No slider");
  // No change event: a browser gives none when the value ends where it began.
  for (const value of ["60", "80"]) {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  input.dispatchEvent(new Event("pointerup", { bubbles: true }));
  show(socket, { ...dj, current: first, volume: 30 });
  await until(() => input.value === "30");
});

test("a refused skip is said on the music side, and the results stay closed", async () => {
  const { page, socket } = await room({ ...dj, current: first });
  const status = playbackStatus(page);
  expect(status?.textContent).toBe("");
  const skip = await pressed(page, socket, "Skip");
  reply(socket, skip?.command ?? "", "stale-play");
  await until(() => status?.textContent === "That song is already over.");
  expect(playbackStatus(page)).toBe(status);
  expect(one(page, ".results")).toBeNull();
  expect(list(page)?.inert).toBe(false);
  expect(said(page)).toBe("");
  await pressed(page, socket, "Pause"); // the next action takes it away
  await until(() => status?.textContent === "");
});

test("playback cannot be controlled while the connection is lost", async () => {
  const { page, socket } = await room({
    ...dj,
    current: first,
    volume: 80,
    isSpeakerOnline: false,
  });
  // The sound's button, then its slider, stand before pause.
  const names = ["Volume", "Volume", "Pause", "Skip"];
  const offNow = () => ["Pause", "Skip"].map((name) => off(page, name));
  const volumeOff = () => slider(page)?.getAttribute("aria-disabled");
  expect([...offNow(), volumeOff()]).toEqual([null, null, null]);
  socket.drop();
  await until(() => volumeOff() === "true");
  expect(controlNames(page)).toEqual(names);
  expect(offNow()).toEqual(["true", "true"]);
  named(page, "Pause")?.click();
  named(page, "Skip")?.click();
  slide(page, 10);
  expect(slider(page)?.value).toBe("80");
  page.clock.advance(1_000);
  const again = await page.socket(2);
  again.accept("person-1", roomView({ ...dj, current: first, volume: 80 }));
  await until(() => volumeOff() === null);
  expect(again.actions).toEqual([]);
});

/** A vote as a guest's view has it. The clock of these tests starts at the cloud's time 1. */
const vote = (changes: Record<string, unknown> = {}) => ({
  closesAt: 30_001,
  totals: { skip: 3, keep: 1 },
  skipsNeeded: 3,
  mine: null as string | null,
  ...changes,
});
const voting = (changes: Record<string, unknown> = {}) => ({ current: first, vote: vote(changes) });
const block = (page: Tab, choice: "Skip" | "Keep") =>
  one(page, `.side[aria-label^="${choice},"]`) as HTMLElement | null;
const sideStatus = (page: Tab) =>
  [...page.root.querySelectorAll('.now [role="status"]')].map((each) => each.textContent).join("");
const tick = (page: Tab) => one(page, ".vote time")?.textContent;
const offer = (page: Tab) => named(page, "Vote to skip");

test("a guest starts a vote, sees their own choice and changes it", async () => {
  const { page, socket } = await room({ current: first });
  offer(page)?.focus();
  offer(page)?.click();
  expect(socket.actions).toMatchObject([{ type: "open-vote", play: "play-1" }]);
  show(socket, voting({ mine: "skip" }));
  await until(() => block(page, "Skip") !== null);
  expect(heading(page)).toBe("Now Song");
  expect(one(page, ".vote h2")?.textContent).toBe("Skip this song?");
  expect(one(page, ".vote")?.textContent).toContain("Skips with 3 votes and a lead.");
  expect(block(page, "Skip")?.getAttribute("aria-pressed")).toBe("true");
  expect(block(page, "Keep")?.getAttribute("aria-pressed")).toBe("false");
  expect(document.activeElement).toBe(block(page, "Skip"));
  expect(offer(page)).toBeUndefined();
  reply(socket, socket.actions[0]?.command ?? "");
  block(page, "Skip")?.click(); // the choice already made
  expect(socket.actions).toHaveLength(1);
  block(page, "Keep")?.click();
  block(page, "Keep")?.click(); // asked already
  expect(socket.actions.slice(1)).toMatchObject([
    { type: "cast-vote", play: "play-1", choice: "keep" },
  ]);
  block(page, "Skip")?.click(); // back, before the room has answered
  expect(socket.actions.at(-1)).toMatchObject({ type: "cast-vote", choice: "skip" });
});

test("a quick second click on Vote to skip casts no other vote", async () => {
  const { page, socket } = await room({ current: first });
  offer(page)?.focus();
  clicked(page, "Vote to skip", 1);
  clicked(page, "Vote to skip", 2);
  show(socket, voting({ mine: "skip" }));
  await until(() => block(page, "Keep") !== null);
  block(page, "Keep")?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
  expect(document.activeElement).toBe(block(page, "Skip"));
  expect([keyDown("Enter", true), keyDown(" ", true)]).toEqual([false, false]);
  expect(socket.actions.map((each) => each.type)).toEqual(["open-vote"]);
});

test("the countdown follows the cloud's clock and stops at 0", async () => {
  const page = tab("/r/ABCDEF", joined);
  const socket = await page.socket();
  page.clock.nowMs = 300_001; // five minutes ahead of the cloud
  socket.accept("person-1", roomView(voting()));
  await until(() => tick(page) === "30 s");
  page.clock.advance(1_000);
  await until(() => tick(page) === "29 s");
  page.clock.advance(40_000);
  await until(() => tick(page) === "0 s");
  expect(block(page, "Skip")).not.toBeNull(); // the room alone ends the vote
  expect(socket.actions).toEqual([]);
});

test("the owner sees the vote without voting, and can skip now", async () => {
  const { page, socket } = await room({ ...dj, current: first });
  const skip = named(page, "Skip");
  skip?.focus();
  show(socket, { ...dj, ...voting() });
  await until(() => named(page, "Skip now") !== undefined);
  expect(named(page, "Skip now")).toBe(skip);
  expect(document.activeElement).toBe(skip);
  expect(one(page, ".vote h2")?.textContent).toBe("Guests are voting");
  expect(one(page, ".vote button")).toBeNull();
  expect(block(page, "Skip")?.getAttribute("role")).toBe("img");
  const sent = await pressed(page, socket, "Skip now");
  expect(sent).toMatchObject({ type: "skip-song", play: "play-1" });
});

test("a kept song says so with its totals, and offers no other vote", async () => {
  const kept = { current: first, kept: { skip: 1, keep: 3 }, voteBlocked: "already-kept" };
  const { page, socket } = await room(kept);
  const line = one(page, ".kept");
  expect(line?.textContent).toBe("Kept: 3 keep, 1 skip");
  expect(sideStatus(page)).toBe("The room kept this song: 1 skip, 3 keep.");
  expect(offer(page)).toBeUndefined();
  show(socket, { ...dj, ...kept, voteBlocked: null });
  await until(() => named(page, "Skip") !== undefined);
  expect(one(page, ".kept")?.textContent).toBe("Kept: 3 keep, 1 skip");
  // A room saved before totals were kept says only that it was.
  show(socket, { current: first, voteBlocked: "already-kept" });
  await until(() => one(page, ".kept") === null);
  expect(offer(page)).toBeUndefined();
});

test("with too few guests the vote is off, and says why to whoever reaches for it", async () => {
  const words = "Too few guests to vote. Ask the owner to skip.";
  const { page, socket } = await room({ current: first, voteBlocked: "too-few-guests" });
  const button = offer(page);
  expect(button?.getAttribute("aria-disabled")).toBe("true");
  const note = one(page, `#${button?.getAttribute("aria-describedby")}`);
  expect(note?.textContent).toBe(words);
  expect(note?.classList.contains("is-asked")).toBe(false);
  button?.click();
  await until(() => note?.classList.contains("is-asked") === true);
  expect(socket.actions).toEqual([]);
  // A press elsewhere puts the note away again.
  one(page, "h1")?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  await until(() => note?.classList.contains("is-asked") === false);
  // The same button once a guest has come, so that it keeps the focus.
  button?.focus();
  show(socket, { current: first, actions: ["vote"] });
  await until(() => offer(page)?.getAttribute("aria-disabled") === null);
  expect(document.activeElement).toBe(offer(page) ?? null);
  expect(page.text()).not.toContain(words);
  show(socket, { ...dj, current: first });
  await until(() => named(page, "Skip") !== undefined);
  expect(page.text()).not.toContain(words);
  expect(offer(page)).toBeUndefined();
});

test("voting leaves the results open", async () => {
  const { page, socket } = await room(voting({ mine: "skip" }));
  await found(page, socket);
  const keep = block(page, "Keep");
  keep?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  keep?.click();
  await until(() => socket.actions.at(-1)?.type === "cast-vote");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(rows(page)).toHaveLength(1);
  one(page, "h1")?.click();
  await until(() => rows(page).length === 0);
});

test("when the vote ends the focus goes to the song's title", async () => {
  const { page, socket } = await room(voting({ mine: "keep" }));
  block(page, "Keep")?.focus();
  show(socket, { current: second });
  await until(() => heading(page) === "Next Song");
  expect(document.activeElement).toBe(one(page, "h1"));
  // Also when the vote kept the song, and the same title stays.
  show(socket, voting({ mine: "keep" }));
  await until(() => block(page, "Keep") !== null);
  block(page, "Keep")?.focus();
  show(socket, { current: first, kept: { skip: 1, keep: 3 }, voteBlocked: "already-kept" });
  await until(() => block(page, "Keep") === null);
  expect(document.activeElement).toBe(one(page, "h1"));
});

test("a control that goes hands the focus to the heading, and no other focus moves", async () => {
  const { page, socket } = await room({ ...dj, pausedBecause: "owner" });
  named(page, "Resume")?.focus();
  show(socket, dj);
  await until(() => heading(page) === "Pick a song");
  expect(document.activeElement).toBe(one(page, "h1"));
  // And on to the title of the song that comes.
  show(socket, { ...dj, current: first });
  await until(() => heading(page) === "Now Song");
  expect(document.activeElement).toBe(one(page, "h1"));
  show(socket, { ...dj, pausedBecause: "owner" });
  await until(() => named(page, "Resume") !== undefined);
  field(page)?.focus();
  show(socket, dj);
  await until(() => heading(page) === "Pick a song");
  expect(document.activeElement).toBe(field(page));
});

test("a vote is announced once, not at every ballot", async () => {
  const { page, socket } = await room({ current: first });
  const statuses = [...page.root.querySelectorAll('.now [role="status"]')];
  expect(sideStatus(page)).toBe("");
  show(socket, voting());
  await until(() => sideStatus(page) === "Skip this song?");
  const said = statuses.flatMap((each) => [...each.childNodes]);
  const changes: MutationRecord[] = [];
  const observer = new MutationObserver((records) => changes.push(...records));
  for (const each of statuses) {
    observer.observe(each, { childList: true, subtree: true, characterData: true });
  }
  show(socket, voting({ totals: { skip: 4, keep: 2 } }));
  await until(() => block(page, "Skip")?.getAttribute("aria-label") === "Skip, 4 votes");
  page.clock.advance(5_000);
  await until(() => tick(page) === "25 s");
  expect(changes).toEqual([]);
  expect(statuses.flatMap((each) => [...each.childNodes])).toEqual(said);
  observer.disconnect();
  show(socket, { current: first, kept: { skip: 1, keep: 3 } });
  await until(() => sideStatus(page) === "The room kept this song: 1 skip, 3 keep.");
});

test("someone else's vote that came first is explained", async () => {
  const { page, socket } = await room({ current: first });
  offer(page)?.click();
  show(socket, voting());
  reply(socket, socket.actions[0]?.command ?? "", "vote-running");
  await until(() => sideStatus(page).includes("Someone else started a vote. Choose below."));
  expect(block(page, "Skip")?.getAttribute("aria-pressed")).toBe("false");
});

test("the words about voting", () => {
  expect(
    ["opened-recently", "already-kept", "too-few-guests", "no-vote", "vote-closed"].map(wordsFor),
  ).toEqual([
    "You started a vote a few minutes ago. Wait a little.",
    "The room has already kept this song.",
    "Too few guests to vote. Ask the owner to skip.",
    "The vote is over.",
    "The vote is over.",
  ]);
});

test("the vote cannot be used while the connection is lost", async () => {
  const { page, socket } = await room(voting({ mine: "skip" }));
  socket.drop();
  await until(() => block(page, "Keep")?.getAttribute("aria-disabled") === "true");
  expect((block(page, "Keep") as HTMLButtonElement).disabled).toBe(false);
  block(page, "Keep")?.click();
  page.clock.advance(1_000);
  const again = await page.socket(2);
  again.accept("person-1", roomView({ current: first }));
  await until(() => offer(page)?.getAttribute("aria-disabled") === null);
  expect(again.actions).toEqual([]);
});

test("each side of the vote says its choice and its votes", async () => {
  const { page } = await room(voting({ totals: { skip: 3, keep: 1 } }));
  for (const [choice, name, count] of [
    ["Skip", "Skip, 3 votes", "3"],
    ["Keep", "Keep, 1 vote", "1"],
  ] as const) {
    const side = block(page, choice);
    expect(side?.getAttribute("aria-label")).toBe(name);
    expect(side?.textContent).toBe(`${choice}${count}`);
  }
});

test("a quick double tap on Skip skips one song, and a later tap counts", async () => {
  const { page, socket } = await room({ ...dj, current: first });
  clicked(page, "Skip", 1);
  show(socket, { ...dj, current: second });
  await until(() => heading(page) === "Next Song");
  reply(socket, socket.actions[0]?.command ?? "");
  await until(() => off(page, "Skip") === null);
  clicked(page, "Skip", 1, 200);
  expect(socket.actions).toHaveLength(1);
  // Each ignored tap moves the time on, so a fast series is one press.
  for (let tap = 0; tap < 3; tap++) clicked(page, "Skip", 1, 400);
  expect(socket.actions).toHaveLength(1);
  clicked(page, "Skip", 1, 500);
  expect(socket.actions).toMatchObject([{ play: "play-1" }, { play: "play-2" }]);
});

test("a series that the browser starts counting anew is still one press", async () => {
  const { page, socket } = await room({ ...dj, current: first });
  clicked(page, "Skip", 1);
  reply(socket, socket.actions[0]?.command ?? "");
  await until(() => off(page, "Skip") === null);
  // Chromium counts 1, 2, 3 and then 1 again.
  clicked(page, "Skip", 2, 200);
  clicked(page, "Skip", 3, 200);
  clicked(page, "Skip", 1, 200);
  expect(socket.actions).toHaveLength(1);
});

test("a slow double click that the browser counts is one press too", async () => {
  const { page, socket } = await room({ ...dj, current: first });
  clicked(page, "Skip", 1);
  reply(socket, socket.actions[0]?.command ?? "");
  await until(() => off(page, "Skip") === null);
  clicked(page, "Skip", 2, 700); // some systems wait longer than the page does
  expect(socket.actions).toHaveLength(1);
});

test("two buttons pressed quickly one after the other both count", async () => {
  const { page, socket } = await room({ ...dj, current: first });
  clicked(page, "Pause", 1);
  clicked(page, "Skip", 1, 200, 90);
  expect(socket.actions.map((each) => each.type)).toEqual(["pause-room", "skip-song"]);
});

test("a quick double tap on Remove removes one song, though another has moved there", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  clicked(page, "Remove Beta", 1);
  show(socket, { ...arranging, waiting: [alpha, gamma] });
  reply(socket, sent(socket)[0]?.command ?? "");
  await until(() => queue(page).length === 2);
  clicked(page, "Remove Gamma", 1, 200);
  expect(sent(socket)).toMatchObject([{ entry: "entry-Beta" }]);
  clicked(page, "Remove Gamma", 1, 500);
  expect(sent(socket)).toHaveLength(2);
});

test("a quick double tap on a queue arrow moves once", async () => {
  const { page, socket } = await room({ ...arranging, waiting: three });
  clicked(page, "Move Gamma up", 1);
  show(socket, { ...arranging, waiting: [alpha, gamma, beta] });
  reply(socket, sent(socket)[0]?.command ?? "");
  await until(() => said(page) === "Gamma, now 2nd in line.");
  clicked(page, "Move Beta up", 1, 200); // now under the finger
  expect(sent(socket)).toHaveLength(1);
});

/** A step of a drag: the slider moves, and nothing is let go. */
function dragTo(page: Tab, value: number) {
  const input = slider(page);
  if (input === null) throw new Error("No slider");
  input.value = `${value}`;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

test("a drag let go while the connection is lost is sent after it returns", async () => {
  const { page, socket } = await room({ ...dj, current: first, volume: 80 });
  dragTo(page, 60);
  socket.drop();
  await until(() => slider(page)?.getAttribute("aria-disabled") === "true");
  dragTo(page, 40);
  expect(slider(page)?.value).toBe("40");
  slider(page)?.dispatchEvent(new Event("pointerup", { bubbles: true }));
  slider(page)?.dispatchEvent(new Event("change", { bubbles: true }));
  page.clock.advance(1_000);
  const again = await page.socket(2);
  again.accept("person-1", roomView({ ...dj, current: first, volume: 80 }));
  await until(() => slider(page)?.getAttribute("aria-disabled") === null);
  expect(again.actions).toMatchObject([{ type: "set-volume", percent: 40 }]);
  expect(slider(page)?.value).toBe("40");
  reply(again, again.actions[0]?.command ?? "");
  show(again, { ...dj, current: first, volume: 25 });
  await until(() => slider(page)?.value === "25");
});

test("a drag back to where it began while the connection is lost sends nothing", async () => {
  const { page, socket } = await room({ ...dj, current: first, volume: 80 });
  dragTo(page, 60);
  socket.drop();
  await until(() => slider(page)?.getAttribute("aria-disabled") === "true");
  dragTo(page, 80);
  slider(page)?.dispatchEvent(new Event("pointerup", { bubbles: true }));
  page.clock.advance(1_000);
  const again = await page.socket(2);
  again.accept("person-1", roomView({ ...dj, current: first, volume: 30 }));
  await until(() => slider(page)?.value === "30");
  expect(again.actions).toEqual([]);
});

const third = { ...play({ title: "Third Song" }), play: "play-3" };
const over = "That song is already over.";

/** Skip on the first song, refused as stale. */
async function staleSkip(viewFirst: boolean) {
  const { page, socket } = await room({ ...dj, current: first });
  const skip = await pressed(page, socket, "Skip");
  if (viewFirst) show(socket, { ...dj, current: second });
  reply(socket, skip?.command ?? "", "stale-play");
  await until(() => playbackStatus(page)?.textContent === over);
  return { page, socket };
}

/** Shows the view and waits for the page to have drawn it. */
async function moveTo(page: Tab, socket: StandInSocket, current: typeof first) {
  show(socket, { ...dj, current });
  await until(() => heading(page) === current.song.title);
}

test("a refusal that arrives after the next song stays until the song changes again", async () => {
  const { page, socket } = await staleSkip(true);
  show(socket, { ...dj, current: second, volume: 30 });
  await until(() => slider(page)?.value === "30");
  expect(playbackStatus(page)?.textContent).toBe(over);
  await moveTo(page, socket, third);
  expect(playbackStatus(page)?.textContent).toBe("");
  await moveTo(page, socket, second); // gone for good
  expect(playbackStatus(page)?.textContent).toBe("");
});

test("a refusal that arrives before the next song goes with it", async () => {
  const { page, socket } = await staleSkip(false);
  await moveTo(page, socket, second);
  expect(playbackStatus(page)?.textContent).toBe("");
  await moveTo(page, socket, first);
  expect(playbackStatus(page)?.textContent).toBe("");
});

test("a refusal goes when nothing plays any more, or something plays again", async () => {
  const { page, socket } = await staleSkip(false);
  show(socket, dj);
  await until(() => heading(page) === "Pick a song");
  expect(playbackStatus(page)?.textContent).toBe("");
  show(socket, { ...dj, pausedBecause: "owner" });
  const resume = await pressed(page, socket, "Resume");
  reply(socket, resume?.command ?? "", "not-paused");
  await until(() => playbackStatus(page)?.textContent === "The music is already playing.");
  await moveTo(page, socket, second);
  expect(playbackStatus(page)?.textContent).toBe("");
});

const running = "Someone else started a vote. Choose below.";

test.each(["before", "after"])(
  "the vote-running line, the view %s it, goes with the vote",
  async (order) => {
    const { page, socket } = await room({ current: first });
    offer(page)?.click();
    const command = socket.actions[0]?.command ?? "";
    if (order === "before") show(socket, voting());
    reply(socket, command, "vote-running");
    await until(() => playbackStatus(page)?.textContent === running);
    if (order === "after") show(socket, voting());
    await until(() => block(page, "Skip") !== null);
    expect(playbackStatus(page)?.textContent).toBe(running);
    // On a laptop the blocks are below the words.
    const line = one(page, ".now .refused") as HTMLElement;
    const blocks = one(page, ".vote") as HTMLElement;
    expect(line.compareDocumentPosition(blocks)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    show(socket, { current: first, kept: { skip: 1, keep: 3 }, voteBlocked: "already-kept" });
    await until(() => block(page, "Skip") === null);
    expect(playbackStatus(page)?.textContent).toBe("");
    show(socket, voting());
    await until(() => block(page, "Skip") !== null);
    expect(playbackStatus(page)?.textContent).toBe("");
  },
);

test.each([
  ["a ring", true, false],
  ["no ring, as after a tap", false, true],
])(
  "the focus of a gone control with %s scrolls only for the keyboard",
  async (_, isRinged, stays) => {
    const { page, socket } = await room(voting({ mine: "keep" }));
    const keep = block(page, "Keep") as HTMLElement;
    keep.focus();
    vi.spyOn(keep, "matches").mockImplementation((s) => s === ":focus-visible" && isRinged);
    const title = one(page, "h1") as HTMLElement;
    const focus = vi.spyOn(title, "focus");
    show(socket, { current: first });
    await until(() => block(page, "Keep") === null);
    expect(focus.mock.calls).toEqual([[{ preventScroll: stays }]]);
  },
);

test.each([
  ["a ring", true, false],
  ["no ring, as after a tap", false, true],
])(
  "the focus of a removed song's button with %s scrolls only for the keyboard",
  async (_, isRinged, stays) => {
    const { page, socket } = await room({ ...arranging, waiting: [alpha] });
    const remove = named(page, "Remove Alpha") as HTMLElement;
    remove.focus();
    vi.spyOn(remove, "matches").mockImplementation((s) => s === ":focus-visible" && isRinged);
    const title = queueTab(page);
    const focus = vi.spyOn(title, "focus");
    show(socket, arranging);
    await until(() => queue(page).length === 0);
    expect(focus.mock.calls).toEqual([[{ preventScroll: stays }]]);
  },
);

const switcher = (page: Tab) => one(page, '.list [role="switch"]') as HTMLButtonElement | null;
const line = (page: Tab) => one(page, ".after");
const switching = { role: "owner", actions: ["search", "add-song", "switch-auto-queue"] };
const followed = { ...switching, afterQueue: "similar-songs" };
const stopping = { ...switching, isAutoQueueOn: false, afterQueue: "stops" };
const switches = (socket: StandInSocket) =>
  socket.actions.filter((each) => each.type === "switch-auto-queue");

test("the line after the queue says what the room says", async () => {
  const endless = "M12 12c-2-2.7";
  const { page, socket } = await room();
  const shown = () => {
    const icon = line(page)?.querySelector("svg");
    return [
      line(page)?.textContent,
      icon?.innerHTML.includes(endless) ? "auto" : icon?.querySelector("rect") && "stop",
      line(page)?.classList.contains("is-quiet"),
    ];
  };
  for (const [afterQueue, words, icon, isQuiet] of [
    ["similar-songs", "Then similar songs", "auto", false],
    ["needs-a-song", "Add a song. Similar ones follow.", "auto", true],
    ["nothing-found", "No similar song found. Add one.", "auto", true],
    ["resting", "Resting. Add a song to go on.", "auto", true],
    ["stops", "Then the music stops", "stop", true],
  ] as const) {
    // Below an empty queue and below songs alike.
    for (const waiting of [[], [song("Theirs", "Minh")]]) {
      show(socket, { afterQueue, waiting, isAutoQueueOn: afterQueue !== "stops" });
      await until(() => line(page)?.textContent === words && queue(page).length === waiting.length);
      expect(shown()).toEqual([words, icon, isQuiet]);
    }
  }
  expect(page.text()).not.toContain("Nothing is waiting");
  // Nothing on the line is read out by itself.
  expect(line(page)?.closest('[role="status"], [aria-live]')).toBeNull();
  expect(line(page)?.querySelector('[role="status"], [aria-live]')).toBeNull();
});

test("the owner switches the auto queue, and a quick second press does nothing", async () => {
  const { page, socket } = await room(followed);
  const button = switcher(page);
  expect([button?.getAttribute("aria-label"), button?.title]).toEqual(["Auto queue", "Auto queue"]);
  expect(button?.getAttribute("aria-checked")).toBe("true");
  expect(button?.getAttribute("aria-disabled")).toBeNull();
  button?.focus();
  clicked(page, "Auto queue", 1);
  await until(() => button?.getAttribute("aria-disabled") === "true");
  clicked(page, "Auto queue", 2);
  clicked(page, "Auto queue", 1, 1_000);
  expect(switches(socket)).toMatchObject([{ type: "switch-auto-queue", isOn: false }]);
  expect(switches(socket)).toHaveLength(1);
  // Never a guess: it changes with the room's view.
  expect(button?.getAttribute("aria-checked")).toBe("true");
  expect(button?.disabled).toBe(false);
  show(socket, { ...stopping, waiting: [song("Theirs", "Minh")] });
  await until(() => button?.getAttribute("aria-checked") === "false");
  reply(socket, switches(socket)[0]?.command ?? "");
  await until(() => button?.getAttribute("aria-disabled") === null);
  expect(switcher(page)).toBe(button);
  expect(document.activeElement).toBe(button);
  // Answered, and later than a double click: the next press turns it back on.
  clicked(page, "Auto queue", 1);
  expect(switches(socket)[1]).toMatchObject({ isOn: true });
});

test("a quick second click does not switch the auto queue back", async () => {
  const { page, socket } = await room(followed);
  clicked(page, "Auto queue", 1);
  show(socket, stopping);
  reply(socket, switches(socket)[0]?.command ?? "");
  await until(() => switcher(page)?.getAttribute("aria-disabled") === null);
  await until(() => switcher(page)?.getAttribute("aria-checked") === "false");
  clicked(page, "Auto queue", 2);
  expect(switches(socket)).toHaveLength(1);
});

test("the focus stays on the switch while the queue and the line change", async () => {
  const { page, socket } = await room(followed);
  const button = switcher(page);
  button?.focus();
  show(socket, { ...followed, current: play(), waiting: [song("Theirs", "Minh")] });
  await until(() => queue(page).length === 1);
  expect(document.activeElement).toBe(button);
  show(socket, { ...switching, afterQueue: "nothing-found", isSpeakerOnline: false });
  await until(() => queue(page).length === 0);
  expect(switcher(page)).toBe(button);
  expect(document.activeElement).toBe(button);
  // It works while the speaker is offline.
  expect(button?.getAttribute("aria-disabled")).toBeNull();
  button?.click();
  expect(switches(socket)).toMatchObject([{ isOn: false }]);
});

test("a refused switch is said above the queue", async () => {
  const { page, socket } = await room(followed);
  switcher(page)?.click();
  reply(socket, switches(socket)[0]?.command ?? "", "forbidden");
  await until(() => said(page) === "You are not allowed to do that.");
  expect(switcher(page)?.getAttribute("aria-checked")).toBe("true");
  expect(panel(page)).toBe("");
});

test("a guest sees the line and no switch", async () => {
  const { page } = await room({ afterQueue: "similar-songs" });
  expect(line(page)?.textContent).toBe("Then similar songs");
  expect(page.root.querySelector('[role="switch"]')).toBeNull();
});

test("the switch cannot be used while the connection is lost", async () => {
  const { page, socket } = await room(followed);
  socket.drop();
  await until(() => switcher(page)?.getAttribute("aria-disabled") === "true");
  expect(switcher(page)?.disabled).toBe(false);
  expect(switcher(page)?.getAttribute("aria-checked")).toBe("true");
  switcher(page)?.click();
  page.clock.advance(1_000);
  const again = await page.socket(2);
  again.accept("person-1", roomView(followed));
  await until(() => switcher(page)?.getAttribute("aria-disabled") === null);
  expect(again.actions).toEqual([]);
});

/** The tests' window starts as wide as a laptop's. */
function resize(width: number) {
  const { happyDOM } = window as unknown as {
    happyDOM: { setViewport: (size: { width: number; height: number }) => void };
  };
  happyDOM.setViewport({ width, height: 768 });
}

const hosting = {
  role: "owner",
  actions: ["search", "add-song", "skip-directly", "control-playback", "end-room"],
};
const dock = (page: Tab) => one(page, "nav.dock");
const header = (page: Tab) => one(page, "header.phone");
const menu = (page: Tab) => one(page, ".menu");
const namesIn = (inside: HTMLElement | null) =>
  [...(inside?.querySelectorAll("a, button") ?? [])].map(
    (each) =>
      each.getAttribute("aria-label") ??
      each.querySelector("[aria-label]")?.getAttribute("aria-label") ??
      each.textContent,
  );
const dots = (page: Tab) => named(page, "More") as HTMLButtonElement;
const dialogHeading = (page: Tab) => one(page, "dialog[open] h2")?.textContent;

async function openMenu(page: Tab) {
  dots(page).focus();
  dots(page).click();
  await until(() => menu(page) !== null && menu(page)?.contains(document.activeElement) === true);
}

test("a laptop has the dock with Home, Invite and, for the owner, End room", async () => {
  const { page, socket } = await room(hosting);
  expect(header(page)).toBeNull();
  expect(namesIn(dock(page))).toEqual(["Mueue", "Invite", "End room"]);
  expect(dock(page)?.querySelector("a")?.getAttribute("href")).toBe("/");
  await page.click("End room");
  await until(() => dialogHeading(page) === "End this room?");
  await page.click("Keep the room", "dialog");
  await page.click("Invite");
  await until(() => dialogHeading(page) === "Invite people");
  await page.click("Close");
  show(socket, {});
  await until(() => named(page, "End room") === undefined);
  expect(namesIn(dock(page))).toEqual(["Mueue", "Invite"]);
});

test("a phone has the same in the menu, and a guest no End room", async () => {
  resize(390);
  const { page, socket } = await room(hosting);
  expect(dock(page)).toBeNull();
  expect(header(page)?.querySelector("a")?.getAttribute("href")).toBe("/");
  expect(menu(page)).toBeNull();
  expect(named(page, "Invite people")).toBeUndefined();
  expect(dots(page).getAttribute("aria-expanded")).toBe("false");
  await openMenu(page);
  expect(dots(page).getAttribute("aria-expanded")).toBe("true");
  expect(namesIn(menu(page))).toEqual(["Invite people", "End room"]);
  expect(document.activeElement).toBe(named(page, "Invite people"));
  await page.click("End room");
  await until(() => dialogHeading(page) === "End this room?" && menu(page) === null);
  await page.click("Keep the room", "dialog");
  await until(() => dialogHeading(page) === undefined);
  expect(document.activeElement).toBe(dots(page));
  show(socket, {});
  await until(() => page.root.querySelector(".controls") === null);
  await openMenu(page);
  expect(namesIn(menu(page))).toEqual(["Invite people"]);
});

test("the menu closes with Escape, a press outside and a choice, and the focus is kept", async () => {
  resize(390);
  const { page } = await room(hosting);
  await openMenu(page);
  pressEscape();
  await until(() => menu(page) === null);
  expect(document.activeElement).toBe(dots(page));

  await openMenu(page);
  one(page, "h1, .first")?.click();
  await until(() => menu(page) === null);
  expect(document.activeElement).toBe(dots(page));

  await openMenu(page);
  const elsewhere = field(page);
  elsewhere?.focus();
  elsewhere?.click();
  await until(() => menu(page) === null);
  expect(document.activeElement).toBe(elsewhere);

  await openMenu(page);
  await page.click("Invite people");
  await until(() => dialogHeading(page) === "Invite people" && menu(page) === null);
  await page.click("Close");
  await until(() => dialogHeading(page) === undefined);
  expect(document.activeElement).toBe(dots(page));
});

test("on a phone the header is set aside while results are open", async () => {
  resize(390);
  const { page, socket } = await room();
  await found(page, socket);
  expect(header(page)?.closest<HTMLElement>(".frame")?.inert).toBe(true);
  await page.click("Close");
  await until(() => header(page)?.closest<HTMLElement>(".frame")?.inert === false);
});

test("the room is named once on the page, at both sizes, with and without a song", async () => {
  for (const width of [390, 1366]) {
    resize(width);
    const { page, socket } = await room();
    const times = () => page.text().split("ABCDEF").length - 1;
    expect(times()).toBe(1);
    show(socket, { current: play() });
    await until(() => heading(page) === "Now Song");
    expect(times()).toBe(1);
    expect(one(page, ".room-name")?.textContent).toBe(width > 860 ? "Room ABCDEF" : undefined);
    page.root.remove();
  }
});

const volumeBox = (page: Tab) => one(page, ".sound-box");
const opener = (page: Tab) => named(page, "Volume") as HTMLButtonElement;
const isLoud = (page: Tab) => volumeBox(page)?.classList.contains("is-open") === true;

test("the sound opens with a press where there is little room, sends the volume once, and closes", async () => {
  resize(1000);
  const { page, socket } = await room({ ...hosting, current: play(), volume: 80 });
  expect(opener(page).getAttribute("aria-expanded")).toBe("false");
  opener(page).click();
  await until(() => isLoud(page) && document.activeElement === slider(page));
  expect(opener(page).getAttribute("aria-expanded")).toBe("true");
  slide(page, 60);
  slide(page, 50);
  page.clock.advance(1_000);
  expect(socket.actions).toMatchObject([{ type: "set-volume", percent: 50 }]);
  pressEscape();
  await until(() => !isLoud(page));
  expect(document.activeElement).toBe(opener(page));

  opener(page).click();
  await until(() => isLoud(page));
  one(page, "h1")?.click();
  await until(() => !isLoud(page));
  expect(document.activeElement).toBe(opener(page));

  opener(page).click();
  await until(() => isLoud(page));
  field(page)?.focus();
  await until(() => !isLoud(page));
  expect(document.activeElement).toBe(field(page));
  expect(socket.actions).toHaveLength(1);
});

const isSaidOpen = (page: Tab) => opener(page).getAttribute("aria-expanded") === "true";
const point = (on: Element | null, type: string, pointerType = "mouse") =>
  on?.dispatchEvent(new PointerEvent(type, { pointerType }));

test("a dragged slider stays open until it is let go, wherever that is", async () => {
  resize(1366);
  const { page } = await room({ ...hosting, current: play() });
  point(volumeBox(page), "pointerenter");
  await until(() => isLoud(page));
  slider(page)?.dispatchEvent(
    new PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }),
  );
  point(volumeBox(page), "pointerleave");
  // Time enough to be drawn closed, if leaving had closed it.
  await new Promise((done) => setTimeout(done, 50));
  expect(isLoud(page) && isSaidOpen(page)).toBe(true);
  window.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
  await until(() => !isLoud(page) && !isSaidOpen(page));
});

test("on a laptop the slider can be reached and changed with the keyboard alone", async () => {
  resize(1366);
  const { page, socket } = await room({ ...hosting, current: play(), volume: 80 });
  expect(controlNames(page)).toEqual(["Volume", "Volume", "Pause", "Skip"]);
  expect(isSaidOpen(page)).toBe(false);
  opener(page).focus();
  await until(() => isLoud(page) && isSaidOpen(page));
  expect(slider(page)?.tabIndex).toBeGreaterThanOrEqual(0);
  slider(page)?.focus();
  slide(page, 75);
  page.clock.advance(300);
  expect(socket.actions).toMatchObject([{ type: "set-volume", percent: 75 }]);
  // Focus inside keeps it open, also through Escape, and through a window made narrow.
  pressEscape();
  resize(1000);
  await until(() => document.activeElement === opener(page));
  expect(isLoud(page) && isSaidOpen(page)).toBe(true);
  // Escape closes a narrow window's, and the window made wide again shows what the focus opens.
  pressEscape();
  await until(() => !isLoud(page));
  resize(1366);
  await until(() => isLoud(page) && isSaidOpen(page));
  field(page)?.focus();
  await until(() => !isLoud(page) && !isSaidOpen(page));
});

test("on a laptop what is said of the sound is what is seen of it, under a mouse and a finger", async () => {
  resize(1366);
  const { page } = await room({ ...hosting, current: play() });
  point(volumeBox(page), "pointerenter");
  await until(() => isLoud(page) && isSaidOpen(page));
  // A mouse that only points takes no focus.
  expect(document.activeElement).toBe(document.body);
  point(volumeBox(page), "pointerleave");
  await until(() => !isLoud(page) && !isSaidOpen(page));
  // A tap opens it, and a press elsewhere closes it.
  point(volumeBox(page), "pointerenter", "touch");
  point(opener(page), "pointerdown", "touch");
  opener(page).dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  await until(() => isLoud(page) && isSaidOpen(page));
  // A finger on the page takes the focus away first. These tests' focus always has a ring.
  (document.activeElement as HTMLElement).blur();
  one(page, "h1")?.click();
  await until(() => !isLoud(page) && !isSaidOpen(page));
});

const isInert = (element: Element | null | undefined) => {
  for (let each = element as HTMLElement | null; each; each = each.parentElement) {
    if (each.inert) return true;
  }
  return false;
};

test("on a phone what the results cover is inert, and the focus goes to the field first", async () => {
  const { page, socket } = await room({ ...hosting, current: play() });
  await found(page, socket);
  const pause = () => named(page, "Pause") as HTMLElement;
  expect(isInert(pause())).toBe(false);
  pause().focus();
  resize(390);
  await until(() => isInert(pause()));
  expect(document.activeElement).toBe(field(page));
  for (const each of [header(page), pause(), opener(page), list(page)]) {
    expect(isInert(each)).toBe(true);
  }
  expect(isInert(field(page))).toBe(false);
  // Tab does not stop at the part that scrolls either, all of it being covered.
  expect(one(page, ".halves")?.getAttribute("tabindex")).toBe("-1");
  resize(1024);
  await until(() => !isInert(pause()));
  expect(isInert(list(page))).toBe(true);
});

const voteRoom = { current: play(), vote: vote(), actions: ["search", "add-song", "vote"] };

test("on a phone the running vote stands between what scrolls and the field", async () => {
  // Starts wide: the tests' window does not report a first change from narrow.
  const { page, socket } = await room(voteRoom);
  const running = () => one(page, ".vote");
  expect(running()?.closest(".now")).not.toBeNull();
  resize(390);
  await until(() => header(page) !== null && running()?.closest(".now, .halves") === null);
  expect(running()?.parentElement?.previousElementSibling?.className).toBe("halves");
  expect(page.root.querySelectorAll(".vote")).toHaveLength(1);
  resize(1024);
  await until(() => running()?.closest(".now") != null);
  expect(page.root.querySelectorAll(".vote")).toHaveLength(1);
  show(socket, { current: play() });
  await until(() => running() === null);
});

test("the focus in a vote moves to the same choice when the width changes", async () => {
  const { page } = await room(voteRoom);
  for (const [width, choice] of [
    [390, "Keep"],
    [1024, "Skip"],
  ] as const) {
    const before = block(page, choice);
    before?.focus();
    resize(width);
    await until(() => block(page, choice) !== before);
    await until(() => document.activeElement === block(page, choice));
  }
});

test("a focus in the vote goes to the field when the width puts results over it", async () => {
  const { page, socket } = await room(voteRoom);
  await found(page, socket);
  expect(isInert(block(page, "Skip"))).toBe(false);
  block(page, "Skip")?.focus();
  resize(800);
  await until(() => document.activeElement === field(page));
});

test("on a phone a vote that opens and ends hands the focus on, and the owner's stays", async () => {
  resize(390);
  const { page, socket } = await room({ current: play(), actions: ["vote"] });
  offer(page)?.focus();
  offer(page)?.click();
  show(socket, { ...voteRoom, vote: vote({ mine: "skip" }) });
  await until(() => block(page, "Skip") !== null);
  await until(() => document.activeElement === block(page, "Skip"));
  show(socket, { current: play({ title: "Next Song" }) });
  await until(() => heading(page) === "Next Song");
  expect(document.activeElement).toBe(one(page, "h1"));

  show(socket, { ...hosting, current: play() });
  await until(() => named(page, "Pause") !== undefined);
  const pause = named(page, "Pause");
  pause?.focus();
  show(socket, { ...hosting, current: play(), vote: vote() });
  await until(() => one(page, ".voting .vote") !== null);
  expect([named(page, "Pause"), document.activeElement]).toEqual([pause, pause]);
  show(socket, { ...hosting, current: play() });
  await until(() => one(page, ".vote") === null);
  expect([named(page, "Pause"), document.activeElement]).toEqual([pause, pause]);
});

test("turning a tablet changes the parts and keeps the text in the field", async () => {
  const { page } = await room(hosting);
  const input = field(page);
  if (input == null) throw new Error("No field");
  input.value = "half a title";
  input.focus();
  const song = one(page, ".now");
  resize(800);
  await until(() => header(page) !== null && dock(page) === null);
  expect([field(page), one(page, ".now")]).toEqual([input, song]);
  expect(input.value).toBe("half a title");
  expect(document.activeElement).toBe(input);

  await openMenu(page);
  await page.click("Invite people");
  await until(() => dialogHeading(page) === "Invite people");
  const dialog = one(page, "dialog[open]");
  resize(1000);
  await until(() => dock(page) !== null && header(page) === null);
  expect(one(page, "dialog[open]")).toBe(dialog);
  expect(field(page)).toBe(input);
  expect(input.value).toBe("half a title");
  await page.click("Close");
  await until(() => dialogHeading(page) === undefined);
  // The button that opened it went with the header.
  expect(document.activeElement).toBe(named(page, "Invite"));
});

const tabNamed = (page: Tab, name: string) =>
  [...page.root.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
    (each) => each.textContent === name,
  ) as HTMLButtonElement;
const queueTab = (page: Tab) => tabNamed(page, "Queue");
const activityTab = (page: Tab) => tabNamed(page, "Activity");
const panelOf = (page: Tab, name: "queue" | "activity") => one(page, `#panel-${name}`);
/** What the tabs say, and which panel can be used. */
const shownTabs = (page: Tab) => ({
  selected: [...page.root.querySelectorAll('[role="tab"][aria-selected="true"]')].map(
    (each) => each.textContent,
  ),
  inOrder: [...page.root.querySelectorAll<HTMLElement>('[role="tab"]')]
    .filter((each) => each.tabIndex === 0)
    .map((each) => each.textContent),
  open: (["queue", "activity"] as const).filter((name) => panelOf(page, name)?.inert === false),
});
const onQueue = { selected: ["Queue"], inOrder: ["Queue"], open: ["queue"] };
const onActivity = { selected: ["Activity"], inOrder: ["Activity"], open: ["activity"] };
const keyOn = (key: string) =>
  document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));

test("the tabs change what is shown, by press and by arrow keys", async () => {
  const { page, socket } = await room({ waiting: [song("Theirs", "Minh")] });
  const tablist = one(page, '[role="tablist"]');
  expect(tablist?.getAttribute("aria-label")).toBe("Queue and activity");
  expect(shownTabs(page)).toEqual(onQueue);
  expect(one(page, ".tabs .count")?.textContent).toBe("You have 0 of 5 waiting");
  expect(page.root.querySelector(".list h2")).toBeNull();
  const row = one(page, ".queue li");

  activityTab(page).click();
  await until(() => shownTabs(page).open[0] === "activity");
  expect(shownTabs(page)).toEqual(onActivity);
  expect(one(page, ".tabs .count")).toBeNull();
  expect(panelOf(page, "activity")?.textContent).toBe("");
  // What changes meanwhile is there on return, in the same list.
  show(socket, { waiting: [song("Theirs", "Minh"), song("More", "Tom")] });
  await until(() => queue(page).length === 2);
  queueTab(page).click();
  await until(() => shownTabs(page).open[0] === "queue");
  expect(one(page, ".queue li")).toBe(row);

  queueTab(page).focus();
  for (const [key, expected] of [
    ["ArrowRight", onActivity],
    ["ArrowRight", onQueue],
    ["ArrowLeft", onActivity],
    ["Home", onQueue],
    ["End", onActivity],
    ["ArrowLeft", onQueue],
  ] as const) {
    keyOn(key);
    await until(() => shownTabs(page).open[0] === expected.open[0]);
    expect(shownTabs(page)).toEqual(expected);
    expect(document.activeElement?.textContent).toBe(expected.selected[0]);
  }
});

test("the tabs cannot be used while results are open", async () => {
  const { page, socket } = await room();
  activityTab(page).click();
  await until(() => shownTabs(page).open[0] === "activity");
  activityTab(page).focus();
  expect(activityTab(page).closest<HTMLElement>("[inert]")).toBeNull();
  await found(page, socket);
  // The tabs are set aside with the queue, and a focus on them goes to the field.
  for (const each of [queueTab(page), activityTab(page)]) {
    expect(each.closest<HTMLElement>(".list")?.inert).toBe(true);
  }
  expect(document.activeElement).toBe(field(page));
  await page.click("Close");
  await until(() => list(page)?.inert === false);
  expect(shownTabs(page)).toEqual(onActivity);
});

const record = (page: Tab) => one(page, ".record");
const isTurning = (page: Tab) => record(page)?.classList.contains("is-playing");

test("the record turns only while a song plays", async () => {
  const { page, socket } = await room();
  expect(record(page)?.getAttribute("aria-hidden")).toBe("true");
  expect(isTurning(page)).toBe(false);
  expect(record(page)?.querySelector("img")).toBeNull();
  const playing = { current: play({ videoId: "A1b2C3d4E_5" }) };
  show(socket, playing);
  await until(() => isTurning(page) === true);
  expect(record(page)?.querySelector("img")?.getAttribute("src")).toBe(
    "https://i.ytimg.com/vi/A1b2C3d4E_5/mqdefault.jpg",
  );
  for (const still of [
    { current: play({ isStarting: true }) },
    { ...playing, pausedBecause: "owner" },
    { pausedBecause: "failures" },
    { ...playing, isSpeakerOnline: false },
    {},
  ]) {
    show(socket, playing);
    await until(() => isTurning(page) === true);
    show(socket, still);
    await until(() => isTurning(page) === false);
  }
  show(socket, playing);
  await until(() => isTurning(page) === true);
  socket.drop();
  await until(() => isTurning(page) === false);
});

test("a phone shows the queue without tabs", async () => {
  resize(390);
  const { page } = await room({ waiting: [song("Theirs", "Minh")] });
  expect(page.root.querySelector('[role="tablist"], [role="tab"], [role="tabpanel"]')).toBeNull();
  expect(record(page)).toBeNull();
  expect(texts(page, ".list h2")).toEqual(["Up next"]);
  expect(page.text()).toContain("You have 0 of 5 waiting");
});

test("a change of width keeps the chosen tab, the queue and the focus", async () => {
  const { page } = await room({ ...arranging, waiting: three });
  activityTab(page).click();
  await until(() => shownTabs(page).open[0] === "activity");
  const row = one(page, ".queue li");
  activityTab(page).focus();
  resize(800);
  await until(() => one(page, '[role="tablist"]') === null);
  await until(() => document.activeElement === one(page, ".list h2"));
  expect(one(page, ".queue li")).toBe(row);
  named(page, "Remove Alpha")?.focus();
  resize(1024);
  // The queue it was in is behind the other tab.
  await until(() => document.activeElement === activityTab(page));
  expect(shownTabs(page)).toEqual(onActivity);
  expect(one(page, ".queue li")).toBe(row);

  queueTab(page).click();
  await until(() => shownTabs(page).open[0] === "queue");
  named(page, "Remove Alpha")?.focus();
  resize(800);
  await until(() => one(page, '[role="tablist"]') === null);
  expect(focused()).toBe("Remove Alpha");
  one(page, ".list h2")?.focus();
  resize(1024);
  await until(() => document.activeElement === queueTab(page));
});

/** An owner who can arrange the queue and also pause, which is an action of another kind. */
const working = {
  ...arranging,
  actions: [...arranging.actions, "control-playback"],
  current: play(),
  waiting: three,
};
const withoutAlpha = { ...working, waiting: [beta, gamma] };
const replies = [
  ["a removal", null, "Removed Alpha."],
  ["a refusal", "not-waiting", wordsFor("not-waiting")],
] as const;

async function openTab(page: Tab, name: "queue" | "activity") {
  (name === "queue" ? queueTab : activityTab)(page).click();
  await until(() => shownTabs(page).open[0] === name);
}
/** What the queue's status comes to hold, each time it changes, and whether it could be heard. */
function listen(page: Tab) {
  const status = queueStatus(page) as HTMLElement;
  const heard: [text: string, isHeard: boolean][] = [];
  const observer = new MutationObserver(() => {
    const isHeard = status.closest("[inert]") === null;
    heard.push([status.textContent ?? "", isHeard]);
  });
  observer.observe(status, { childList: true, subtree: true, characterData: true });
  return heard;
}

test.each(replies)(
  "%s that reaches a hidden queue is given once, whatever is done meanwhile",
  async (_, refused, words) => {
    const { page, socket } = await room(working);
    const heard = listen(page);
    const command = await press(page, socket, "Remove Alpha");
    await openTab(page, "activity");
    if (refused === null) show(socket, withoutAlpha);
    reply(socket, command, refused);
    await settle();
    named(page, "Pause")?.click();
    await settle();
    expect(said(page)).toBe("");
    await openTab(page, "queue");
    await until(() => said(page) === words);
    await openTab(page, "activity");
    await openTab(page, "queue");
    await settle();
    expect(heard).toEqual([[words, true]]);
    // Once given, the next action takes it away, as always.
    reply(socket, socket.actions.at(-1)?.command ?? "");
    await settle();
    named(page, "Pause")?.click();
    await until(() => said(page) === "");
  },
);

test.each(replies)(
  "%s that arrives under results is given after them",
  async (_, refused, words) => {
    const { page, socket } = await room(working);
    const heard = listen(page);
    const command = await press(page, socket, "Remove Alpha");
    await found(page, socket);
    if (refused === null) show(socket, withoutAlpha);
    reply(socket, command, refused);
    await settle();
    expect(said(page)).toBe("");
    await page.click("Close");
    await until(() => said(page) === words);
    await settle();
    expect(heard).toEqual([[words, true]]);
  },
);

test("news under results stays held when the width changes", async () => {
  const { page, socket } = await room(working);
  const command = await press(page, socket, "Remove Alpha");
  await openTab(page, "activity");
  await found(page, socket);
  reply(socket, command, "not-waiting");
  resize(390);
  await until(() => header(page) !== null);
  await settle();
  expect(said(page)).toBe("");
  await page.click("Close");
  await until(() => said(page) === wordsFor("not-waiting"));
});

test("a move answered before its view is told although something else was done", async () => {
  const { page, socket } = await room(working);
  const command = await press(page, socket, "Move Gamma up");
  reply(socket, command);
  await settle();
  named(page, "Pause")?.click();
  await settle();
  show(socket, { ...working, waiting: [alpha, gamma, beta] });
  await until(() => said(page) === "Gamma, now 2nd in line.");
});

test("a confirmation does not take the place of a refusal that waits", async () => {
  const { page, socket } = await room(working);
  const first = await press(page, socket, "Remove Alpha");
  const second = await press(page, socket, "Remove Beta");
  await openTab(page, "activity");
  reply(socket, first, "forbidden");
  await settle();
  show(socket, { ...working, waiting: [alpha, gamma] });
  reply(socket, second);
  await settle();
  await openTab(page, "queue");
  await until(() => said(page) !== "");
  await settle();
  expect(said(page)).toBe(wordsFor("forbidden"));
});

test("a newer refusal takes the place of news that waits", async () => {
  const { page, socket } = await room(working);
  const first = await press(page, socket, "Remove Alpha");
  const second = await press(page, socket, "Remove Beta");
  await openTab(page, "activity");
  show(socket, withoutAlpha);
  reply(socket, first);
  await settle();
  reply(socket, second, "forbidden");
  await settle();
  await openTab(page, "queue");
  await until(() => said(page) !== "");
  await settle();
  expect(said(page)).toBe(wordsFor("forbidden"));
});

/** The browser shuts off the page behind a modal dialog without marking it, so any change counts. */
test("news stays held while Invite is open as the window narrows", async () => {
  const { page, socket } = await room(working);
  const command = await press(page, socket, "Remove Alpha");
  await openTab(page, "activity");
  show(socket, withoutAlpha);
  reply(socket, command);
  await settle();
  const heard = listen(page);
  await page.click("Invite");
  await until(() => dialogHeading(page) === "Invite people");
  resize(800);
  await until(() => header(page) !== null);
  await settle();
  expect(heard).toEqual([]);
  await page.click("Close");
  await until(() => said(page) === "Removed Alpha.");
  await settle();
  expect(heard).toEqual([["Removed Alpha.", true]]);
});

test("a refusal that arrives while End room is open is given after it", async () => {
  const { page, socket } = await room(working);
  const command = await press(page, socket, "Remove Alpha");
  const heard = listen(page);
  await page.click("End room");
  await until(() => dialogHeading(page) === "End this room?");
  reply(socket, command, "not-waiting");
  await settle();
  expect(heard).toEqual([]);
  await page.click("Keep the room");
  await until(() => said(page) === wordsFor("not-waiting"));
  await settle();
  expect(heard).toEqual([[wordsFor("not-waiting"), true]]);
});

test("news that waits is dropped when the connection is in another name", async () => {
  const { page, socket } = await room(working);
  const command = await press(page, socket, "Remove Alpha");
  await openTab(page, "activity");
  reply(socket, command, "not-waiting");
  await settle();
  socket.drop();
  page.clock.advance(1_000);
  const again = await page.socket(2);
  again.accept("person-2", roomView(working));
  await settle();
  await openTab(page, "queue");
  await settle();
  expect(said(page)).toBe("");
});

test("the record rests while results lie over it", async () => {
  const { page, socket } = await room({ current: play() });
  expect(isTurning(page)).toBe(true);
  await found(page, socket);
  await until(() => isTurning(page) === false);
  await page.click("Close");
  await until(() => isTurning(page) === true);
});

test.each([
  ["the keyboard's focus is brought into view", true],
  ["a pointer's user is not scrolled", false],
])("after a change of width %s", async (_, isRinged) => {
  const { page } = await room(working);
  const seen: (string | null)[] = [];
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (
    this: HTMLElement,
  ) {
    seen.push(this.getAttribute("aria-label") ?? this.textContent);
  });
  const matches = Element.prototype.matches;
  vi.spyOn(HTMLElement.prototype, "matches").mockImplementation(function (
    this: HTMLElement,
    selector: string,
  ) {
    return selector === ":focus-visible" ? isRinged : matches.call(this, selector);
  });
  named(page, "Move Beta down")?.focus();
  resize(800);
  await until(() => header(page) !== null);
  await settle();
  expect(seen).toEqual(isRinged ? ["Move Beta down"] : []);
  resize(1024);
  await until(() => header(page) === null);
  await settle();
  expect(seen).toEqual(isRinged ? ["Move Beta down", "Move Beta down"] : []);
});

test("the record stays upright where motion is reduced", async () => {
  // The chosen tab's place is drawn 100px along the row of tabs.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return box(0, this.matches(".slot") ? 100 : 0, 52);
  });
  const { page, socket } = await room();
  const disc = one(page, ".record .disc") as HTMLElement;
  // The record itself never turns, so its shadow falls straight down.
  expect(record(page)?.style.transform).toBe("translateX(100px)");
  expect(disc.style.transform).toMatch(/^rotate\([1-9]/);
  const animate = vi.spyOn(HTMLElement.prototype, "animate");
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  activityTab(page).click();
  await until(() => shownTabs(page).open[0] === "activity");
  expect(record(page)?.style.transform).toBe("translateX(100px)");
  expect(disc.style.transform).toBe("rotate(0deg)");
  expect(animate).not.toHaveBeenCalled();
  socket.drop();
});

type ShownEvent = LogLine["event"];

const start = new Date(2027, 0, 1, 14, 0).getTime();
const at = (cursor: number, event: ShownEvent, minutes = 0): LogLine => ({
  cursor,
  at: start + minutes * 60_000,
  event,
});
const numbSong = { title: "Numb", videoId: "kXYiU_JCYtU" };
const theirsBy = { by: "Tom", isMine: false };
const mineBy = { by: "Anh", isMine: true };
const added = (cursor: number, who = theirsBy, minutes = 0) =>
  at(cursor, { type: "song-added", entry: numbSong, ...who }, minutes);

/** Tells a list as the room does, which is newest first. */
function tellList(
  socket: StandInSocket,
  lines: readonly LogLine[],
  hasOlder = false,
  before: number | null = null,
) {
  socket.tell({ type: "activity", before, lines: lines.toReversed(), hasOlder });
}
const tellLive = (socket: StandInSocket, ...lines: LogLine[]) =>
  socket.tell({ type: "log", lines });

const chatLines = (page: Tab) => [...page.root.querySelectorAll(".chat li")];
const heardLine = (line: Element) =>
  (line.querySelector(".spoken") ?? line.querySelector("p"))?.textContent;
const seenLine = (line: Element) =>
  line.querySelector(".bubble, p [aria-hidden]")?.textContent ??
  line.querySelector("p")?.textContent;
const timeOfDay = (minutes: number) =>
  new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(
    start + minutes * 60_000,
  );

async function chatWith(lines: readonly LogLine[], hasOlder = false) {
  const { page, socket } = await room();
  tellList(socket, lines, hasOlder);
  await until(() => chatLines(page).length === lines.length);
  return { page, socket };
}

const entry = numbSong;
const kinds: readonly (readonly [ShownEvent, string, string?])[] = [
  [{ type: "song-added", entry, ...theirsBy }, "Added Numb", "Tom added Numb"],
  [{ type: "song-removed", entry, ...theirsBy }, "Removed Numb", "Tom removed Numb"],
  [{ type: "song-moved", entry, ...theirsBy }, "Moved Numb", "Tom moved Numb"],
  [{ type: "song-skipped", entry, ...theirsBy }, "Skipped Numb", "Tom skipped Numb"],
  [{ type: "paused", ...theirsBy }, "Paused the music", "Tom paused the music"],
  [{ type: "resumed", ...mineBy }, "Resumed the music", "You resumed the music"],
  [{ type: "room-woke", ...mineBy }, "Woke the room", "You woke the room"],
  [
    { type: "auto-queue-switched", enabled: true, ...theirsBy },
    "Switched auto queue on",
    "Tom switched auto queue on",
  ],
  [
    { type: "auto-queue-switched", enabled: false, ...mineBy },
    "Switched auto queue off",
    "You switched auto queue off",
  ],
  [{ type: "song-added", entry, ...mineBy }, "Added Numb", "You added Numb"],
  [{ type: "joined", person: "Tom", isMine: false }, "Tom joined"],
  [{ type: "joined", person: "Anh", isMine: true }, "Anh joined", "You joined"],
  [{ type: "auto-picked", entry }, "Auto queue picked Numb"],
  [{ type: "song-started", entry }, "Numb started"],
  [{ type: "song-skipped", entry, by: null, isMine: false }, "Guests skipped Numb"],
  [
    { type: "song-failed", entry, why: "This song is not available" },
    "Numb would not play: this song is not available",
  ],
  [{ type: "vote-opened" }, "A vote to skip started"],
  [
    { type: "vote-closed", result: "skip", totals: { skip: 4, keep: 1 } },
    "Vote to skip: 4 skip, 1 keep",
  ],
  [{ type: "auto-queue-rested" }, "Auto queue is resting"],
  [{ type: "auto-queue-woke" }, "Auto queue is back"],
  [{ type: "paused-after-failures" }, "The music stopped after songs would not play"],
  [{ type: "player-lost" }, "The speaker disconnected"],
  [{ type: "player-returned" }, "The speaker is back"],
];

test("every kind of activity has its words", async () => {
  const { page } = await chatWith(kinds.map(([event], i) => at(i + 1, event)));
  const lines = chatLines(page);
  expect(lines.map(seenLine)).toEqual(kinds.map(([, seen]) => seen));
  expect(lines.map(heardLine)).toEqual(kinds.map(([, seen, heard]) => heard ?? seen));
  // Only what people did is a bubble, with the title bold and the song's picture.
  expect(lines.map((each) => each.querySelector(".bubble") !== null)).toEqual(
    kinds.map((_, i) => i < 10),
  );
  expect(texts(page, ".bubble b")).toEqual(["Numb", "Numb", "Numb", "Numb", "Numb"]);
  expect(lines[0]?.querySelector("img")?.getAttribute("loading")).toBe("lazy");
  expect(lines[0]?.querySelector("img")?.getAttribute("src")).toContain(entry.videoId);
  expect(lines[4]?.querySelector("img")).toBeNull();
  // What is seen of a bubble is not read as well as its sentence.
  expect(lines[0]?.querySelector(".bubble")?.getAttribute("aria-hidden")).toBe("true");
  const chat = one(page, ".chat");
  expect(chat?.querySelector("ol")).not.toBeNull();
  expect(chat?.closest('[role="status"], [role="log"], [aria-live]')).toBeNull();
  expect(chat?.querySelector('[role="status"], [role="log"], [aria-live]')).toBeNull();
  expect(chat?.querySelector("svg")).toBeNull();
  expect(chat?.tabIndex).toBe(0);
  expect(panelOf(page, "activity")?.hasAttribute("tabindex")).toBe(false);
});

test("messages in a row show the name and the circle once, and the reader's own neither", async () => {
  const tom = { by: "👩‍🚀 Tom", isMine: false };
  const { page } = await chatWith([
    added(1, tom),
    added(2, tom),
    added(3, tom),
    added(4, mineBy),
    added(5, mineBy),
    added(6, tom),
    at(7, { type: "song-started", entry }),
    added(8, tom),
  ]);
  const parts = chatLines(page).map((each) => [
    each.querySelector(".who")?.textContent ?? "",
    each.querySelector(".face")?.textContent ?? "",
    each.classList.contains("is-mine"),
  ]);
  const name = ["👩‍🚀 Tom", "", false];
  expect(parts).toEqual([
    name,
    ["", "", false],
    ["", "👩‍🚀", false],
    ["", "", true],
    ["", "", true],
    ["👩‍🚀 Tom", "👩‍🚀", false],
    ["", "", false],
    ["👩‍🚀 Tom", "👩‍🚀", false],
  ]);
  const hues = [...page.root.querySelectorAll<HTMLElement>(".face")].map((each) =>
    each.style.getPropertyValue("--face-hue"),
  );
  expect(new Set(hues).size).toBe(1);
  expect(hues[0]).not.toBe("");
});

test("the time shows above the first line and after 10 quiet minutes", async () => {
  const lost: ShownEvent = { type: "player-lost" };
  const { page, socket } = await chatWith([added(1, theirsBy, 0), added(2, theirsBy, 9 + 59 / 60)]);
  expect(texts(page, ".chat time")).toEqual([timeOfDay(0)]);
  // Ten minutes after the line before it, and a message after a time starts a new row.
  tellLive(socket, added(3, theirsBy, 19 + 59 / 60), at(4, lost, 20));
  await until(() => chatLines(page).length === 4);
  expect(texts(page, ".chat time")).toEqual([timeOfDay(0), timeOfDay(19 + 59 / 60)]);
  expect(texts(page, ".chat .who")).toEqual(["Tom", "Tom"]);
});

const tabLabel = (page: Tab) => activityTab(page).getAttribute("aria-label");
const hasDot = (page: Tab) => activityTab(page).querySelector(".new") !== null;

test("the tab's dot shows for what others do, not for the reader or a song that starts", async () => {
  const theirJoin = at(1, { type: "joined", person: "Minh", isMine: false });
  const { page, socket } = await chatWith([theirJoin, added(2)]);
  expect(shownTabs(page)).toEqual(onQueue);
  expect([hasDot(page), tabLabel(page)]).toEqual([false, null]);

  tellLive(
    socket,
    added(3, mineBy),
    at(4, { type: "song-started", entry }),
    at(5, { type: "song-skipped", entry, by: null, isMine: false }),
    at(6, { type: "vote-opened" }),
  );
  await until(() => chatLines(page).length === 6);
  expect(hasDot(page)).toBe(false);

  tellLive(socket, added(7));
  await until(() => hasDot(page));
  expect(tabLabel(page)).toBe("Activity, something new");
  activityTab(page).click();
  await until(() => !hasDot(page));
  expect(tabLabel(page)).toBeNull();
  // Seen at once while the chat is open, and still seen after leaving it.
  tellLive(socket, added(8));
  await until(() => chatLines(page).length === 8);
  expect(hasDot(page)).toBe(false);
  queueTab(page).click();
  await until(() => shownTabs(page).open[0] === "queue");
  expect(hasDot(page)).toBe(false);

  // Missed while the connection was lost: news.
  socket.drop();
  page.clock.advance(1000);
  const again = await page.socket(2);
  again.accept("person-1", roomView());
  tellList(again, [theirJoin, added(2), added(9)]);
  await until(() => hasDot(page));

  // Another person on this browser: the old lines go, and their first list is not news.
  again.tell({ type: "welcome", who: "person-2", expiresAt: 1, now: 1 });
  again.tell({ type: "room", view: roomView() as View as never });
  tellList(again, [added(20)]);
  await until(() => chatLines(page).length === 1);
  expect(hasDot(page)).toBe(false);
});

test("the dot shows while results cover the chat, and goes when it can be seen", async () => {
  const { page, socket } = await chatWith([added(1)]);
  await openTab(page, "activity");
  await found(page, socket);
  tellLive(socket, added(2));
  await until(() => hasDot(page));
  await page.click("Close");
  await until(() => !hasDot(page));
});

const showOlder = (page: Tab) =>
  page.root.querySelector<HTMLButtonElement>('.chat button[aria-label="Show older"]');
const reads = (socket: StandInSocket) =>
  socket.actions.filter((each) => each.type === "read-activity");
const isOlderOff = (page: Tab) => showOlder(page)?.getAttribute("aria-disabled") === "true";

test("older lines come on request, once for a quick double press", async () => {
  const { page, socket } = await chatWith([added(51), added(52)], true);
  expect(showOlder(page)?.classList.contains("opening")).toBe(true);
  await openTab(page, "activity");
  showOlder(page)?.focus();
  for (const detail of [1, 2]) {
    const click = { bubbles: true, detail, clientX: 10, clientY: 10 };
    showOlder(page)?.dispatchEvent(new MouseEvent("click", click));
  }
  showOlder(page)?.click();
  await until(() => isOlderOff(page));
  expect(reads(socket)).toMatchObject([{ before: 51 }]);
  expect(showOlder(page)?.disabled).toBe(false);

  tellList(socket, [added(49), added(50)], true, 51);
  await until(() => chatLines(page).length === 4);
  expect(isOlderOff(page)).toBe(false);
  expect(document.activeElement).toBe(showOlder(page));

  showOlder(page)?.click();
  await until(() => isOlderOff(page));
  socket.drop();
  await until(() => showOlder(page) === null);
  page.clock.advance(1000);
  const again = await page.socket(2);
  again.accept("person-1", roomView());
  tellList(again, [added(49), added(50), added(51), added(52)], true);
  await until(() => showOlder(page) !== null && !isOlderOff(page));
  // Not repeated by itself.
  expect(reads(again)).toEqual([]);
  showOlder(page)?.click();
  expect(reads(again)).toMatchObject([{ before: 49 }]);
});

// A deployment moves between versions, and an older cloud closes on a message it does not know.
test("older lines are offered only by a connection that has listed the activity", async () => {
  const hosted = { ...hosting, current: play() };
  const { page, socket } = await room(hosted);
  tellList(socket, [added(81), added(82)], true);
  await until(() => chatLines(page).length === 2);
  expect(showOlder(page)).not.toBeNull();
  await page.click("Pause");
  const pause = socket.actions.find((each) => each.type === "pause-room");

  socket.drop();
  await until(() => showOlder(page) === null);
  // An older cloud: the room is shown and no list follows.
  page.clock.advance(1000);
  const older = await page.socket(2);
  older.accept("person-1", roomView(hosted));
  await until(() => older.actions.length > 0);
  expect(chatLines(page)).toHaveLength(2);
  expect(showOlder(page)).toBeNull();
  expect(older.actions).toEqual([pause]);
  older.tell({ type: "log", lines: [added(83)] });
  await until(() => chatLines(page).length === 3);
  expect(showOlder(page)).toBeNull();

  older.drop();
  page.clock.advance(5000);
  const newer = await page.socket(3);
  newer.accept("person-1", roomView(hosted));
  expect(showOlder(page)).toBeNull();
  tellList(newer, [added(81), added(82), added(83)], true);
  await until(() => showOlder(page) !== null);
  showOlder(page)?.click();
  expect(reads(newer)).toMatchObject([{ before: 81 }]);
});

test("when nothing older is left the focus stays in the chat", async () => {
  const { page, socket } = await chatWith([added(2)], true);
  await openTab(page, "activity");
  showOlder(page)?.focus();
  showOlder(page)?.click();
  tellList(socket, [added(1)], false, 2);
  await until(() => showOlder(page) === null);
  expect(document.activeElement).toBe(one(page, ".chat"));
});

const box = (top: number, left: number, height: number) =>
  ({
    top,
    left,
    height,
    width: 100,
    bottom: top + height,
    right: left + 100,
    x: left,
    y: top,
  }) as DOMRect;

const linePx = 50;
const stripPx = 64;
const headPx = 20;
const chatPx = 200;

/**
 * The tests' DOM lays nothing out. This gives the chat a height, and each of its lines 50px one
 * under the other, which is enough to follow the reader's place.
 */
function layOut(page: Tab) {
  const chat = one(page, ".chat") as HTMLElement;
  const cursorsNow = () => [...chat.querySelectorAll<HTMLElement>("[data-cursor]")];
  let scrolled = 0;
  let width = 600;
  const highest = () => Math.max(0, cursorsNow().length * linePx - chatPx);
  Object.defineProperties(chat, {
    clientHeight: { get: () => chatPx },
    clientWidth: { get: () => width },
    scrollHeight: { get: () => Math.max(chatPx, cursorsNow().length * linePx) },
    scrollTop: {
      get: () => Math.min(scrolled, highest()),
      set: (top: number) => {
        scrolled = Math.min(Math.max(0, top), highest());
      },
    },
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    // With the keyboard on Show older, the button's strip stands above the scrolling area.
    const isPinned = chat.querySelector(".older :focus-visible") !== null;
    if (this === chat) return box(isPinned ? stripPx : 0, 0, isPinned ? chatPx - stripPx : chatPx);
    // A time, a name and the whole item start above the item's message.
    const isHead = this.matches("li, time, .who");
    const marked = isHead ? this.closest("li")?.querySelector("[data-cursor]") : this;
    const at = cursorsNow().indexOf(marked as HTMLElement);
    const top = at < 0 ? 0 : at * linePx - chat.scrollTop;
    return isHead ? box(top - headPx, 0, headPx) : box(top, 0, linePx);
  });
  const topOf = (cursor: number) =>
    chat.querySelector(`[data-cursor="${cursor}"]`)?.getBoundingClientRect().top;
  const scrollByReader = (top: number) => {
    chat.scrollTop = top;
    chat.dispatchEvent(new Event("scroll"));
  };
  const narrow = () => {
    width -= 100;
  };
  return { chat, topOf, scrollByReader, narrow };
}

const run = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => added(from + i));

/** The room is lost and found again, with this as the newest of its log. */
async function reconnect(page: Tab, socket: StandInSocket, lines: readonly LogLine[]) {
  socket.drop();
  page.clock.advance(1000);
  const again = await page.socket(2);
  again.accept("person-1", roomView());
  tellList(again, lines, true);
  return again;
}

test("a place lost in a gap is taken again from what is then seen", async () => {
  const { page, socket } = await chatWith(run(81, 129), true);
  await openTab(page, "activity");
  const chat = layOut(page);
  tellLive(socket, added(130));
  await until(() => chatLines(page).length === 50);
  chat.scrollByReader(0);

  const again = await reconnect(page, socket, run(132, 181));
  await until(() => chat.topOf(81) === undefined && chat.topOf(132) !== undefined);
  const before = chat.topOf(132);
  showOlder(page)?.click();
  tellList(again, run(82, 131), true, 132);
  await until(() => chatLines(page).length === 100);
  expect(chat.topOf(132)).toBe(before);
});

test("news of another person stays when a reconnect drops its line", async () => {
  const { page, socket } = await chatWith(run(121, 130).map((line) => added(line.cursor, mineBy)));
  tellLive(socket, at(131, { type: "joined", person: "Minh", isMine: false }));
  await until(() => hasDot(page));
  const started: ShownEvent = { type: "song-started", entry };
  await reconnect(
    page,
    socket,
    Array.from({ length: 50 }, (_, i) => at(141 + i, started)),
  );
  await until(() => chatLines(page).length === 50);
  expect(hasDot(page)).toBe(true);
  expect(tabLabel(page)).toBe("Activity, something new");
  activityTab(page).click();
  await until(() => !hasDot(page));
  queueTab(page).click();
  await until(() => shownTabs(page).open[0] === "queue");
  expect(hasDot(page)).toBe(false);
});

test("another reader's welcome clears the earlier one from the screen at once", async () => {
  const mine = { ...song("Alpha", "Anh"), isMine: true };
  const { page, socket } = await room({ waiting: [mine] });
  tellList(socket, [added(1, mineBy)]);
  await until(() => chatLines(page).length === 1);
  socket.drop();
  page.clock.advance(1000);
  const again = await page.socket(2);
  again.events.opened();
  again.tell({ type: "welcome", who: "person-2", expiresAt: 1, now: 1 });
  // Neither the room nor its list has come yet.
  await until(() => chatLines(page).length === 0);
  expect(page.text()).not.toContain("added by you");
  expect(page.text()).not.toContain("You added Numb");
  again.tell({ type: "room", view: roomView() as View as never });
  tellList(again, [added(2)]);
  await until(() => chatLines(page).length === 1);
});

test("the record goes to the chosen tab's place, whatever the tabs are measured from", async () => {
  const { page } = await room();
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.matches(".tabs")) return box(0, 100, 64);
    const isActivity = this.closest('[role="tab"]')?.id === "tab-activity";
    return box(0, isActivity ? 255 : 100, 52);
  });
  activityTab(page).click();
  await until(() => shownTabs(page).open[0] === "activity");
  await until(() => record(page)?.style.transform.startsWith("translateX(155px)") === true);
});

test("the keyboard's focus on Show older moves a line out from under its strip, once", async () => {
  const { page, socket } = await chatWith(run(81, 129), true);
  await openTab(page, "activity");
  const chat = layOut(page);
  tellLive(socket, added(130));
  await until(() => chatLines(page).length === 50);
  // Line 100 is the first that is fully in view, 10px down.
  chat.scrollByReader(19 * linePx - 10);
  expect(chat.topOf(100)).toBe(10);

  showOlder(page)?.focus();
  expect(chat.topOf(100)).toBe(stripPx);
  showOlder(page)?.click();
  tellList(socket, run(31, 80), true, 81);
  await until(() => chatLines(page).length === 100);
  expect(chat.topOf(100)).toBe(stripPx);
  // The button is outside the scrolling area now, so its scroll keys are passed on to it.
  const press = (key: string) =>
    showOlder(page)?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  const from = chat.chat.scrollTop;
  expect(press("ArrowUp")).toBe(false);
  expect(chat.chat.scrollTop).toBe(from - 40);
  press("PageDown");
  expect(chat.chat.scrollTop).toBe(from - 40 + chatPx - 40);
  press("Home");
  expect(chat.chat.scrollTop).toBe(0);
  press("End");
  expect(chat.chat.scrollTop).toBeGreaterThan(from);
  // Keys held with Ctrl, Alt or the command key are the browser's.
  const home = { key: "Home", ctrlKey: true, bubbles: true, cancelable: true };
  expect(showOlder(page)?.dispatchEvent(new KeyboardEvent("keydown", home))).toBe(true);
  // Other keys are the button's own.
  expect(press("Enter")).toBe(true);
  chat.scrollByReader(from);
  expect(chat.topOf(100)).toBe(stripPx);
  // A key let go while the button is pinned moves nothing more.
  chat.scrollByReader(chat.chat.scrollTop + 20);
  showOlder(page)?.dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowDown", bubbles: true }));
  expect(chat.topOf(100)).toBe(stripPx - 20);
  // The chat may change its size before the browser has said that a key scrolled it.
  press("ArrowUp");
  chat.narrow();
  tellLive(socket, added(131));
  await until(() => chatLines(page).length === 101);
  expect(chat.topOf(100)).toBe(stripPx + 20);
  showOlder(page)?.blur();
  expect(chat.topOf(100)).toBe(stripPx + 20);
});

test("a message, a name and a time each count by itself under the strip", async () => {
  const lines = run(81, 129).map((line) =>
    line.cursor === 100 ? added(100, { by: "Mai", isMine: false }) : line,
  );
  const { page, socket } = await chatWith(lines, true);
  await openTab(page, "activity");
  const chat = layOut(page);
  tellLive(socket, added(130));
  await until(() => chatLines(page).length === 50);
  const name = () =>
    chat.chat.querySelector('[data-cursor="100"]')?.closest("li")?.querySelector(".who");

  // The name is partly scrolled away, and its message is wholly in view.
  chat.scrollByReader(19 * linePx - 10);
  expect(name()?.getBoundingClientRect().top).toBe(-10);
  showOlder(page)?.focus();
  expect(chat.topOf(100)).toBe(stripPx);

  showOlder(page)?.blur();
  // The name is wholly in view too, so it is the one brought out.
  chat.scrollByReader(19 * linePx - 25);
  showOlder(page)?.focus();
  expect(name()?.getBoundingClientRect().top).toBe(stripPx);
});

test("a reader at the newest line stays there when Show older takes the focus", async () => {
  const { page, socket } = await chatWith(run(81, 129), true);
  await openTab(page, "activity");
  const chat = layOut(page);
  tellLive(socket, added(130));
  await until(() => chatLines(page).length === 50);
  chat.scrollByReader(Number.MAX_SAFE_INTEGER);
  const bottom = chat.chat.scrollTop;
  showOlder(page)?.focus();
  expect(chat.chat.scrollTop).toBe(bottom);
});

const pullTab = (page: Tab) => one(page, "button.pull") as HTMLButtonElement;
const drawer = (page: Tab) => one(page, "dialog.drawer") as HTMLDialogElement;
const drawerLines = (page: Tab) => page.root.querySelectorAll(".drawer .chat li").length;
const tabDot = (page: Tab) => pullTab(page).querySelector(".new") !== null;

/** A phone's room with these lines told. */
async function phoneWith(lines: readonly LogLine[]) {
  // The first list is what the page opened with, so it is told once.
  const { page, socket } = await room();
  tellList(socket, lines);
  // Narrowed afterwards: happy-dom does not tell a page opened narrow that it has widened.
  resize(390);
  await until(() => page.root.querySelector("button.pull") !== null);
  return { page, socket };
}

async function openDrawer(page: Tab) {
  pullTab(page).click();
  await until(() => drawer(page).open && drawer(page).querySelector(".chat") !== null);
}

const shut = (page: Tab) => until(() => !drawer(page).open);

test("a tap on the tab opens the activity, and Close gives the focus back", async () => {
  const { page } = await phoneWith([added(1), added(2)]);
  expect([drawer(page).open, pullTab(page).getAttribute("aria-label")]).toEqual([
    false,
    "Activity",
  ]);
  expect(page.root.querySelector(".chat")).toBeNull();

  pullTab(page).focus();
  await openDrawer(page);
  await until(() => drawerLines(page) === 2);
  expect(one(page, ".drawer h2")?.textContent).toBe("Activity");
  await page.click("Close", "dialog");
  await shut(page);
  expect(document.activeElement).toBe(pullTab(page));
  expect(page.root.querySelector(".chat")).toBeNull();

  // The same by Escape, which the browser tells the dialog, and by a tap beside it.
  await openDrawer(page);
  drawer(page).dispatchEvent(new Event("cancel", { cancelable: true }));
  await shut(page);
  await openDrawer(page);
  drawer(page).click();
  await shut(page);
  expect(document.activeElement).toBe(pullTab(page));
});

test("the dot shows for what others do, not for the reader or a song that starts", async () => {
  const theirJoin = at(1, { type: "joined", person: "Minh", isMine: false });
  const { page, socket } = await phoneWith([theirJoin, added(2)]);
  expect(tabDot(page)).toBe(false);
  tellLive(socket, added(3, mineBy), at(4, { type: "song-started", entry: numbSong }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(tabDot(page)).toBe(false);

  tellLive(socket, added(5));
  await until(() => tabDot(page));
  expect(pullTab(page).getAttribute("aria-label")).toBe("Activity, something new");
  await openDrawer(page);
  await until(() => !tabDot(page));

  // One count for both widths: what was read in the drawer is not new in the tab.
  await page.click("Close", "dialog");
  await shut(page);
  resize(1024);
  await until(() => page.root.querySelector('[role="tab"]') !== null);
  expect(hasDot(page)).toBe(false);
});

test("the tab is away during a vote and while results are open", async () => {
  const { page, socket } = await phoneWith([added(1)]);
  expect(pullTab(page).hidden).toBe(false);
  pullTab(page).focus();
  show(socket, voting());
  await until(() => pullTab(page).hidden === true);
  // A keyboard on the tab is not left with nothing.
  await until(() => document.activeElement === one(page, "h1"));
  show(socket, { current: play() });
  await until(() => !pullTab(page).hidden);

  await found(page, socket);
  await until(() => pullTab(page).hidden === true);
  await page.click("Close");
  await until(() => !pullTab(page).hidden);

  // A drawer that is open when a vote starts stays open.
  await openDrawer(page);
  show(socket, voting());
  await until(() => page.root.querySelector(".voting .vote") !== null);
  expect(drawer(page).open).toBe(true);
  await page.click("Close", "dialog");
  await shut(page);
  // The tab is away, so the focus goes to the song's name.
  expect(document.activeElement).toBe(one(page, "h1"));
});

test("widening with the drawer open leaves it shut, and shows the Activity tab", async () => {
  const { page } = await phoneWith([added(1)]);
  await openDrawer(page);
  resize(1024);
  await until(() => page.root.querySelector("dialog.drawer") === null);
  await until(() => document.activeElement === activityTab(page));
  expect(shownTabs(page)).toEqual(onActivity);
  expect(hasDot(page)).toBe(false);

  resize(390);
  await until(() => page.root.querySelector("dialog.drawer") !== null);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(drawer(page).open).toBe(false);
});

type Finger = { x?: number; y?: number };

/** A pointer event as a browser would send it. The tests' DOM has no fingers and no layout. */
const pointer = (on: EventTarget, type: string, { x = 0, y = 0 }: Finger = {}) =>
  on.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      pointerId: 1,
      isPrimary: true,
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: x,
      clientY: y,
    }),
  );
const click = (on: HTMLElement) =>
  on.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
const aMoment = () => new Promise((resolve) => setTimeout(resolve, 20));

test("a press that moved is no tap, whatever broke the pull off", async () => {
  const { page } = await phoneWith([added(1)]);
  const press = async (to: Finger, isLost: boolean) => {
    pointer(pullTab(page), "pointerdown", { x: 377, y: 260 });
    pointer(window, "pointermove", to);
    if (isLost) window.dispatchEvent(new Event("blur"));
    await aMoment();
    pointer(window, "pointerup", to);
    click(pullTab(page));
    await aMoment();
  };
  await press({ x: 360, y: 260 }, true);
  expect(drawer(page).open).toBe(false);
  // Straight down is a scroll, and no tap either.
  await press({ x: 377, y: 290 }, false);
  expect(drawer(page).open).toBe(false);
  // A tap that trembles is still one.
  await press({ x: 373, y: 263 }, false);
  expect(drawer(page).open).toBe(true);
});

test("a press that starts beside the open drawer never pulls it", async () => {
  const { page } = await phoneWith([added(1)]);
  await openDrawer(page);
  pointer(drawer(page), "pointerdown", { x: 0, y: 400 });
  pointer(window, "pointermove", { x: 200, y: 400 });
  expect(drawer(page).style.transform).toBe("");
  pointer(window, "pointerup", { x: 200, y: 400 });
  click(drawer(page));
  await aMoment();
  expect(drawer(page).open).toBe(true);
});

test("widening with the focus on the drawer's tab hands it to the chosen tab", async () => {
  const { page } = await phoneWith([added(1)]);
  pullTab(page).focus();
  resize(1024);
  await until(() => page.root.querySelector('[role="tab"]') !== null);
  await until(() => document.activeElement === queueTab(page));
  expect(shownTabs(page)).toEqual(onQueue);
});

/** Lays out every chat there will be, as `layOut` does the one there is. */
function layOutEvery() {
  const scrolled = new WeakMap<Element, number>();
  const linesIn = (chat: Element) => [...chat.querySelectorAll("[data-cursor]")];
  const highest = (chat: Element) => Math.max(0, linesIn(chat).length * linePx - chatPx);
  const sizes: Record<string, PropertyDescriptor> = {
    clientHeight: { get: () => chatPx },
    clientWidth: { get: () => 600 },
    scrollHeight: {
      get(this: Element) {
        return Math.max(chatPx, linesIn(this).length * linePx);
      },
    },
    scrollTop: {
      get(this: Element) {
        return Math.min(scrolled.get(this) ?? 0, highest(this));
      },
      set(this: Element, top: number) {
        scrolled.set(this, Math.min(Math.max(0, top), highest(this)));
      },
    },
  };
  for (const [name, size] of Object.entries(sizes)) {
    Object.defineProperty(HTMLElement.prototype, name, { ...size, configurable: true });
  }
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const chat = this.closest(".chat");
    if (chat === null || chat === this) return box(0, 0, chatPx);
    const marked = this.matches("li") ? this.querySelector("[data-cursor]") : this;
    const at = linesIn(chat).indexOf(marked as Element);
    return box(at * linePx - (chat as HTMLElement).scrollTop, 0, linePx);
  });
  return () => {
    for (const name of Object.keys(sizes)) Reflect.deleteProperty(HTMLElement.prototype, name);
  };
}

test("a pull that never opened keeps the reader's place and the dot", async () => {
  const takeAway = layOutEvery();
  const { page, socket } = await chatWith(run(81, 129));
  await openTab(page, "activity");
  const chat = () => one(page, ".chat") as HTMLElement;
  chat().scrollTop = 400;
  chat().dispatchEvent(new Event("scroll"));
  await openTab(page, "queue");
  resize(390);
  await until(() => page.root.querySelector("button.pull") !== null);
  tellLive(socket, added(130));
  await until(() => tabDot(page));

  pointer(pullTab(page), "pointerdown", { x: 377, y: 260 });
  pointer(window, "pointermove", { x: 310, y: 260 });
  await until(() => drawerLines(page) > 0);
  pointer(window, "pointercancel");
  await shut(page);
  await aMoment();
  expect(tabDot(page)).toBe(true);

  resize(1024);
  await until(() => page.root.querySelector('[role="tab"]') !== null);
  await openTab(page, "activity");
  expect(chat().scrollTop).toBe(400);
  takeAway();
});

test("the window widening during a pull leaves the tabs and the dot as they were", async () => {
  const { page, socket } = await phoneWith([added(1)]);
  tellLive(socket, added(2));
  await until(() => tabDot(page));
  pointer(pullTab(page), "pointerdown", { x: 377, y: 260 });
  pointer(window, "pointermove", { x: 310, y: 260 });
  await until(() => drawerLines(page) > 0);
  resize(1024);
  await until(() => page.root.querySelector('[role="tab"]') !== null);
  await until(() => document.activeElement === queueTab(page));
  expect([shownTabs(page), hasDot(page)]).toEqual([onQueue, true]);
});

test("the tab's tooltip is its name", async () => {
  const { page, socket } = await phoneWith([added(1)]);
  expect(pullTab(page).title).toBe("Activity");
  tellLive(socket, added(2));
  await until(() => pullTab(page).title === "Activity, something new");
});

test("the song's name is brought into view after a key, and the page stays put after a tap", async () => {
  const { page, socket } = await phoneWith([added(1)]);
  show(socket, { current: play() });
  const intoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  const closeDuringVote = async (input: () => void) => {
    await openDrawer(page);
    show(socket, voting());
    await until(() => pullTab(page).hidden === true);
    input();
    drawer(page).dispatchEvent(new Event("cancel", { cancelable: true }));
    await shut(page);
    await until(() => document.activeElement === one(page, "h1"));
    show(socket, { current: play() });
    await until(() => pullTab(page).hidden === false);
  };

  // The narrowing itself brings the focus into view, a moment later: not what is looked at here.
  await aMoment();
  intoView.mockClear();
  await closeDuringVote(() => pointer(drawer(page), "pointerdown", { x: 0 }));
  expect(intoView).not.toHaveBeenCalled();
  await closeDuringVote(() =>
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  expect(intoView).toHaveBeenCalledWith({ block: "nearest" });
});

const logo = (page: Tab) => one(page, ".frame .home-link") as HTMLElement;
const inDock = (page: Tab, name: string) => () =>
  one(page, `.dock [aria-label="${name}"]`) as HTMLElement;

async function widen(page: Tab) {
  resize(1024);
  await until(() => dock(page) !== null);
}

async function narrow(page: Tab) {
  resize(390);
  await until(() => header(page) !== null);
}

const readers = [
  ["owner", owner, ["Invite", "End room"]],
  ["guest", {}, ["Invite"]],
] as const;

/** Focuses one, changes the width, and waits for the focus to arrive at the other. */
async function handed(
  page: Tab,
  from: () => HTMLElement,
  change: typeof widen,
  to: () => HTMLElement,
) {
  from().focus();
  await change(page);
  await until(() => document.activeElement === to());
}

test.each(readers)("a widening window hands the focus to the dock, for the %s", async (...each) => {
  const [, view, buttons] = each;
  const { page } = await room(view);
  await narrow(page);
  await handed(
    page,
    () => logo(page),
    widen,
    () => logo(page),
  );
  // More stands for all the dock's buttons, and goes to the first.
  await narrow(page);
  await handed(page, () => dots(page), widen, inDock(page, "Invite"));
  // An entry of the open menu goes to the dock's button for it.
  for (const name of buttons) {
    await narrow(page);
    await openMenu(page);
    const entry = name === "Invite" ? "Invite people" : name;
    await handed(page, () => named(page, entry) as HTMLElement, widen, inDock(page, name));
  }
});

test.each(readers)(
  "a narrowing window hands the focus to the header, for the %s",
  async (...each) => {
    const [, view, buttons] = each;
    const { page } = await room(view);
    // Once narrow and back, or happy-dom does not tell of the first narrowing.
    await narrow(page);
    await widen(page);
    await handed(
      page,
      () => logo(page),
      narrow,
      () => logo(page),
    );
    for (const name of buttons) {
      await widen(page);
      await handed(page, inDock(page, name), narrow, () => dots(page));
    }
  },
);

test("without the focus in the header or the dock, a change of width takes none", async () => {
  const { page } = await room(owner);
  await narrow(page);
  await widen(page);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(document.activeElement).toBe(document.body);
  await narrow(page);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(document.activeElement).toBe(document.body);
});
