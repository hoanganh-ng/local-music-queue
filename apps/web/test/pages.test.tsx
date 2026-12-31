// @vitest-environment happy-dom
import { afterEach, expect, test } from "vitest";
import { roomView, song, until, video } from "./stand-ins.ts";
import { type Answer, tab } from "./tab.tsx";

const joined: Record<string, Answer> = { "POST /api/join": [200, { room: "room-1" }] };
const signedOut: Record<string, Answer> = { "GET /api/me": [401] };
const telegram =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Telegram-Android/11.2.0";

afterEach(() => {
  document.documentElement.removeAttribute("style");
});

type Tab = ReturnType<typeof tab>;
const google = (page: Tab) => page.root.querySelector('form[action="/auth/google/start"]');
const title = (page: Tab) => page.root.querySelector("h1")?.textContent;
const home = (page: Tab) =>
  [...page.root.querySelectorAll('a[href="/"]')].find((each) => each.textContent === "Home");

/** What a screen reader is told about the room code field. */
function atField(page: Tab) {
  const input = page.field("Room code");
  const id = input?.getAttribute("aria-describedby") ?? "";
  const reason = document.getElementById(id)?.textContent;
  return [input?.value, input?.getAttribute("aria-invalid"), reason];
}

test("a refused code returns to Home with the code still there", async () => {
  const page = tab("/r/ZZZZZZ", {
    ...signedOut,
    "POST /api/join": [409, { refused: "no-such-room" }],
  });
  await until(() => page.field("Room code") != null);
  expect(window.location.pathname).toBe("/");
  const reason = "No open room has this code. Check it and try again.";
  expect(atField(page)).toEqual(["ZZZZZZ", "true", reason]);
  // So that a screen reader reads the code and why it was refused.
  expect(document.activeElement).toBe(page.field("Room code"));
  expect(page.sockets).toHaveLength(0);
});

test("a refusal is forgotten on going back or forward", async () => {
  const page = tab("/r/ZZZZZZ", {
    ...signedOut,
    "POST /api/join": [409, { refused: "no-such-room" }],
  });
  await until(() => page.field("Room code") != null);
  // The app starts listening for Back only after its first paint.
  await new Promise((resolve) => setTimeout(resolve, 50));
  window.dispatchEvent(new PopStateEvent("popstate"));
  await until(() => page.field("Room code")?.value === "");
  expect(page.field("Room code")?.hasAttribute("aria-invalid")).toBe(false);
});

test("Home takes no focus without a refusal", async () => {
  const page = tab("/", signedOut);
  await until(() => page.button("Continue with Google") !== undefined);
  expect(document.activeElement).toBe(document.body);
});

test("a remembered room that has ended is no longer offered", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "old-room"]]));
  const page = tab("/r/ABCDEF", {
    "GET /api/speaker": [200, { isPaired: false, isWaiting: false, room: null }],
    "POST /api/join": [409, { refused: "no-such-room" }],
  });
  const socket = await page.socket();
  socket.drop(4004);
  await until(() => page.field("Room code") != null);
  expect(page.field("Room code")?.value).toBe("ABCDEF");
  expect(page.text()).not.toContain("Back to your last room");
  expect(page.sockets).toHaveLength(1);
});

test("too many wrong codes are explained at the field", async () => {
  const page = tab("/r/ABCDEF", {
    ...signedOut,
    "POST /api/join": [429, { refused: "too-many-attempts" }],
  });
  await until(() => page.field("Room code") != null);
  const reason = "Too many wrong codes. Wait a few minutes.";
  expect(atField(page)).toEqual(["ABCDEF", "true", reason]);
});

test("another refusal keeps a panel of its own", async () => {
  const page = tab("/r/ABCDEF", { "POST /api/join": [409, { refused: "service-full" }] });
  await until(() => page.text().includes("Every room is in use."));
  expect(window.location.pathname).toBe("/r/ABCDEF");
  expect(page.button("Try again")).toBeUndefined();
  expect(home(page)).toBeDefined();
});

test("an invite link in Telegram offers the link instead of Google", async () => {
  const signIn = { "POST /api/join": [401] as const };
  const page = tab("/r/ABCDEF?from=chat", signIn, { userAgent: telegram });
  await until(() => page.button("Copy link") !== undefined);
  expect(title(page)).toBe("Open this in your browser");
  expect(page.text()).toContain("Google does not allow signing in from inside a chat app.");
  expect(page.text()).toContain("Or type the address and enter the code ABCDEF.");
  expect(google(page)).toBeNull();
  expect(home(page)).toBeDefined();
  await page.click("Copy link");
  await until(() => page.text().includes("Link copied."));
  // Built from the code, so that nothing else in the address is passed on.
  expect(page.copied).toEqual([`${window.location.origin}/r/ABCDEF`]);
  await page.click("Sign in here anyway");
  await until(() => google(page) !== null);
  expect(title(page)).toBe("Join room ABCDEF");
  expect(google(page)?.querySelector("input")?.value).toBe("/r/ABCDEF");
  expect(document.activeElement).toBe(page.button("Continue with Google"));
});

test("Home in a chat app offers our address instead of Google", async () => {
  const page = tab("/?from=chat", signedOut, { userAgent: telegram, isCopyRefused: true });
  await until(() => page.button("Copy link") !== undefined);
  expect(page.text()).toContain("Open this in your browser");
  expect(google(page)).toBeNull();
  await page.click("Copy link");
  await until(() => page.text().includes(`Copy this link: ${window.location.origin}`));
  expect(page.text()).not.toContain("from=chat");
  await page.click("Sign in here anyway");
  await until(() => google(page) !== null);
  expect(page.text()).not.toContain("Open this in your browser");
});

test("an invite link asks only for the sign-in and says what is kept", async () => {
  const page = tab("/r/ABCDEF", { "POST /api/join": [401] });
  await until(() => google(page) !== null);
  expect(title(page)).toBe("Join room ABCDEF");
  expect(page.text()).toContain("We do not keep your email.");
  expect(page.field("Room code")).toBeUndefined();
  expect(home(page)).toBeDefined();
});

test("a session that ends in a room of unknown code asks to sign in", async () => {
  const page = tab("/", {
    "GET /api/speaker": [200, { isPaired: true, isWaiting: true, room: null }],
    "POST /api/rooms": [200, { room: "room-9" }],
  });
  await page.click("Start room");
  const socket = await page.socket();
  expect(page.root.querySelector('[role="status"]')?.textContent).toBe("Connecting…");
  expect(home(page)).toBeDefined();
  page.cloud.routes["GET /api/me"] = [401];
  socket.drop();
  await until(() => google(page) !== null);
  expect(title(page)).toBe("Sign in");
  expect(google(page)?.querySelector("input")?.value).toBe("/");
});

test("a panel that replaces the room takes our own colour", async () => {
  const page = tab("/r/ABCDEF", joined);
  const socket = await page.socket();
  socket.accept();
  await until(() => page.button("Copy link") !== undefined);
  // Task 6 makes the Room page take the song's colour. Until then it is set here.
  document.documentElement.style.setProperty("--h", "28");
  socket.tell({ type: "room-ended" });
  await until(() => document.documentElement.style.getPropertyValue("--h") === "195");
  expect(home(page)).toBeDefined();
});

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
  const theirs = song("Their Song", "Minh");
  socket.accept("person-1", roomView({ waiting: [theirs] }));

  await page.submit("YouTube link", "https://youtu.be/A1b2C3d4E_5", "Look up");
  await until(() => socket.actions.length === 1);
  const [ask] = socket.actions;
  expect(ask).toMatchObject({ type: "ask-link", link: "https://youtu.be/A1b2C3d4E_5" });
  await until(() => page.button("Look up")?.disabled === true);
  socket.tell({ type: "answer", command: ask?.command ?? "", refused: null });
  socket.tell({ type: "results", lookup: ask?.command ?? "", videos: [video("My Song")] });

  await page.click("Add");
  page.button("Add")?.click();
  await until(() => page.button("Add")?.disabled === true);
  const sent = socket.actions.filter((each) => each.type === "add-song");
  expect(sent).toHaveLength(1);
  const mine = song("My Song", "Anh");
  const view = roomView({ waiting: [theirs, mine] });
  socket.tell({ type: "room", view: view as never });
  socket.tell({ type: "answer", command: sent[0]?.command ?? "", refused: null });

  await until(() => page.button("Add")?.disabled === false); // the results stay open
  const waiting = [...page.root.querySelectorAll("ol li")].map((item) => item.textContent);
  expect(waiting).toEqual([
    "Their Song (A Channel), added by Minh",
    "My Song (A Channel), added by Anh",
  ]);
});

test("a remembered room is connected to directly, and joined again only once", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "old-room"]]));
  const page = tab("/r/abcdef", joined);
  const first = await page.socket(1);
  expect(first.room).toBe("old-room");
  expect(page.requests).not.toContain("POST /api/join");
  first.events.opened();
  first.tell({ type: "room-ended" });
  const second = await page.socket(2);
  expect(second.room).toBe("room-1");
  second.events.opened();
  second.drop(4003);
  await until(() => page.text().includes("You are not in this room"));
  expect(page.requests.filter((each) => each === "POST /api/join")).toHaveLength(1);
});

test("a room that ends while shown says so, is forgotten and is not joined again", async () => {
  const page = tab("/r/ABCDEF", joined);
  const socket = await page.socket();
  socket.accept("person-1", roomView({ role: "owner", actions: ["end-room"] }));
  await page.click("End room");
  expect(socket.actions).toEqual([]);
  await page.click("Yes, end the room");
  expect(socket.actions).toMatchObject([{ type: "end-room" }]);
  socket.tell({ type: "room-ended" });
  socket.drop(4004);
  await until(() => page.text().includes("The room has ended"));
  expect(page.requests.filter((each) => each === "POST /api/join")).toHaveLength(1);
  expect(localStorage.getItem("rooms")).not.toContain("ABCDEF");
});

test("a link that cannot be copied is shown as text", async () => {
  const page = tab("/r/ABCDEF", joined, { isCopyRefused: true });
  const socket = await page.socket();
  socket.accept();
  const link = `${window.location.origin}/r/ABCDEF`;
  await until(() => page.button("Copy link") !== undefined);
  expect(page.text()).not.toContain(link);
  await page.click("Copy link");
  await until(() => page.text().includes(link));
});

test("a wrong room code is answered on the page", async () => {
  const page = tab("/r/ZZZZZZ", { "POST /api/join": [409, { refused: "no-such-room" }] });
  await until(() => page.text().includes("No open room has this code. Check it and try again."));
  expect(page.sockets).toHaveLength(0);
});

test("the page says when the speaker is offline and why the room paused", async () => {
  const page = tab("/r/ABCDEF", joined);
  const socket = await page.socket();
  socket.accept("person-1", roomView({ isSpeakerOnline: false, pausedBecause: "failures" }));
  await until(() => page.text().includes("The speaker is offline"));
  expect(page.text()).toContain(
    "Playback paused after three failed songs. The owner can end this room and start a new one.",
  );
  expect(page.button("Look up")?.disabled).toBe(true);
  expect(page.button("End room")).toBeUndefined();
});

test("a title with markup is shown as text", async () => {
  const page = tab("/r/ABCDEF", joined);
  const socket = await page.socket();
  const title = "<img src=x onerror=alert(1)>";
  socket.accept("person-1", roomView({ waiting: [song(title, null)] }));
  await until(() => page.text().includes(title));
  expect(page.root.querySelector("img")).toBeNull();
});

test("coming back to the page reconnects at once", async () => {
  const page = tab("/r/ABCDEF", joined);
  const socket = await page.socket();
  socket.accept();
  await until(() => page.button("Look up") !== undefined);
  socket.drop();
  document.dispatchEvent(new Event("visibilitychange"));
  expect(page.sockets).toHaveLength(2);
  page.sockets[1]?.drop(1011);
  await page.socket(2);
});

test("a connection refused because the session expired shows Sign in", async () => {
  const page = tab("/r/ABCDEF", { ...joined, "GET /api/me": [401] });
  const socket = await page.socket();
  socket.drop();
  await until(() => page.button("Continue with Google") !== undefined);
  expect(page.sockets).toHaveLength(1);
});

test("only a passing failure to join offers to try again", async () => {
  const wrong = tab("/r/ZZZZZZ", {
    ...signedOut,
    "POST /api/join": [409, { refused: "no-such-room" }],
  });
  await until(() => wrong.text().includes("No open room has this code. Check it and try again."));
  expect(wrong.button("Try again")).toBeUndefined();

  const page = tab("/r/ABCDEF", { "POST /api/join": [503, { refused: "try-again" }] });
  await until(() => page.button("Try again") !== undefined);
  page.cloud.routes["POST /api/join"] = [200, { room: "room-1" }];
  await page.click("Try again");
  await page.socket();
});

test("a remembered room seen ending is not joined again", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "room-1"]]));
  const page = tab("/r/ABCDEF", joined);
  const socket = await page.socket();
  socket.accept();
  socket.tell({ type: "room-ended" });
  await until(() => page.text().includes("The room has ended"));
  expect(page.requests).not.toContain("POST /api/join");
});

test("an open room has a way to the Home page, where people sign out", async () => {
  const page = tab("/r/ABCDEF", joined);
  (await page.socket()).accept();
  await until(() => page.button("Copy link") !== undefined);
  expect(page.root.querySelector('a[href="/"]')?.textContent).toBe("Home");
});
