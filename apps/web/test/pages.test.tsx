// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { openSessionChannel } from "../src/signed-out.ts";
import { play, roomView, until } from "./stand-ins.ts";
import { type Answer, tab } from "./tab.tsx";

const joined: Record<string, Answer> = { "POST /api/join": [200, { room: "room-1" }] };
const signedOut: Record<string, Answer> = { "GET /api/me": [401] };
const telegram =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Telegram-Android/11.2.0";

afterEach(() => {
  document.documentElement.removeAttribute("style");
  vi.restoreAllMocks();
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
  // After the code, ready to be corrected.
  const input = page.field("Room code");
  expect([input?.selectionStart, input?.selectionEnd]).toEqual([6, 6]);
  expect(page.sockets).toHaveLength(0);
});

test("a refused code takes the place of its link in the history", async () => {
  const push = vi.spyOn(window.history, "pushState");
  const replace = vi.spyOn(window.history, "replaceState");
  const page = tab("/r/ZZZZZZ", { "POST /api/join": [409, { refused: "no-such-room" }] });
  await until(() => page.field("Room code") != null);
  expect(replace).toHaveBeenLastCalledWith(null, "", "/");
  expect(push).not.toHaveBeenCalled();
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
  page.cloud.pixels = new Uint8ClampedArray(
    Array.from({ length: 48 * 27 }, () => [200, 30, 30, 255]).flat(),
  );
  const socket = await page.socket();
  socket.accept("person-1", roomView({ current: play() }));
  await until(() => document.documentElement.style.getPropertyValue("--h") === "28");
  socket.tell({ type: "room-ended" });
  await until(() => document.documentElement.style.getPropertyValue("--h") === "195");
  expect(home(page)).toBeDefined();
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
  await page.click("End room", "dialog");
  expect(socket.actions).toMatchObject([{ type: "end-room" }]);
  socket.tell({ type: "room-ended" });
  socket.drop(4004);
  await until(() => page.text().includes("The room has ended"));
  expect(page.requests.filter((each) => each === "POST /api/join")).toHaveLength(1);
  expect(localStorage.getItem("rooms")).not.toContain("ABCDEF");
});

test("a wrong room code is answered on the page", async () => {
  const page = tab("/r/ZZZZZZ", { "POST /api/join": [409, { refused: "no-such-room" }] });
  await until(() => page.text().includes("No open room has this code. Check it and try again."));
  expect(page.sockets).toHaveLength(0);
});

test("coming back to the page reconnects at once", async () => {
  const page = tab("/r/ABCDEF", joined);
  const socket = await page.socket();
  socket.accept();
  await until(() => page.button("Search") !== undefined);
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
  await until(() => page.button("Invite") !== undefined);
  const way = page.root.querySelector('a[href="/"]');
  expect(way?.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("Mueue");
});

test("one status element says each state in turn, with the reason for a refusal", async () => {
  const page = tab("/r/ABCDEF", { "POST /api/join": [503, { refused: "try-again" }] });
  await until(() => page.button("Try again") !== undefined);
  const status = page.root.querySelector('.alone [role="status"]');
  expect(status?.textContent).toBe("Could not join the roomSomething went wrong. Try again.");
  expect(page.root.querySelectorAll('[role="status"]')).toHaveLength(1);
  const said = () => page.root.querySelector('.alone [role="status"]');

  page.cloud.routes["POST /api/join"] = [200, { room: "room-1" }];
  await page.click("Try again");
  const socket = await page.socket();
  await until(() => status?.textContent === "Connecting…");
  expect(said()).toBe(status);
  page.cloud.routes["GET /api/me"] = [401];
  socket.drop();
  await until(() => status?.textContent === "Join room ABCDEF");
  expect(said()).toBe(status);
});

test("a room ending while connecting is said by the same status element", async () => {
  const page = tab("/r/ABCDEF", joined);
  const socket = await page.socket();
  const status = page.root.querySelector('.alone [role="status"]');
  expect(status?.textContent).toBe("Connecting…");
  socket.drop(4004);
  await until(() => status?.textContent === "The room has ended");
  expect(page.root.querySelector('.alone [role="status"]')).toBe(status);
});

test("an owner signed out in another tab is asked back into the started room", async () => {
  const page = tab("/", {
    "GET /api/speaker": [200, { isPaired: true, isWaiting: true, room: null }],
    "POST /api/rooms": [200, { room: "room-9" }],
  });
  await page.click("Start room");
  (await page.socket()).accept("person-1", roomView({ role: "owner", actions: ["end-room"] }));
  await until(() => window.location.pathname === "/r/ABCDEF");
  page.cloud.routes["GET /api/me"] = [401];
  const other = openSessionChannel();
  other.announceSignOut();
  await until(() => google(page) !== null);
  other.close();
  expect(title(page)).toBe("Join room ABCDEF");
  expect(google(page)?.querySelector("input")?.value).toBe("/r/ABCDEF");
});
