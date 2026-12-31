// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { wordsFor } from "../src/wording.ts";
import { play, roomView, type StandInSocket, song, until, video } from "./stand-ins.ts";
import { type Answer, tab } from "./tab.tsx";

const joined: Record<string, Answer> = { "POST /api/join": [200, { room: "room-1" }] };
const link = "https://youtu.be/A1b2C3d4E_5";

afterEach(() => {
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

  await until(() => page.button("Added") !== undefined); // the results stay open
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

test("at the limit Add is off and the page says why", async () => {
  const { page, socket } = await room({ ownWaiting: { count: 3, limit: 3 } });
  await found(page, socket);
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
  page.button("End room")?.focus();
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
  page.button("End room")?.focus();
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
  expect(texts(page, ".list h2")).toEqual(["Up next"]);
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
  expect(page.text()).toContain("Nothing is waiting. Add a song.");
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
  const { page } = await room({ ...owner, isSpeakerOnline: false });
  expect(heading(page)).toBe("Pick a song");
  expect(page.text()).not.toContain("The speaker is ready.");
  expect(warning(page)).toContain(
    "Check that its computer is on and connected. The room ends if it stays away too long.",
  );
});

test("after three failures the owner is told to start a new room", async () => {
  const { page, socket } = await room({ ...owner, pausedBecause: "failures" });
  expect(warning(page)).toContain("3 songs in a row would not play");
  expect(warning(page)).toContain(
    "Check the player on the speaker's computer, then end this room and start a new one.",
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
  for (const absent of ["Skip", "Pause", "Remove", "Unpair", "Move"]) {
    expect(names.filter((name) => name?.includes(absent))).toEqual([]);
  }
  expect(page.root.querySelector('input[type="range"], [role="switch"]')).toBeNull();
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
