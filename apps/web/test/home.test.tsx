// @vitest-environment happy-dom
import { render } from "preact";
import { afterEach, expect, test } from "vitest";
import type { Environment } from "../src/environment.ts";
import { HomePage } from "../src/home-page.tsx";
import { play, roomView, until } from "./stand-ins.ts";
import { type Answer, tab } from "./tab.tsx";

afterEach(() => {
  document.documentElement.removeAttribute("style");
});

type Room = { id: string; code: string };
const speaker = (isPaired: boolean, isWaiting: boolean, room: Room | null = null): Answer => [
  200,
  { isPaired, isWaiting, room },
];
const unpaired = speaker(false, false);
const ready = speaker(true, true);
const away = speaker(true, false);
const signedOut: Record<string, Answer> = { "GET /api/me": [401] };

type Tab = ReturnType<typeof tab>;
const note = (page: Tab) => page.root.querySelector('.mine [role="alert"]')?.textContent;
const sent = (page: Tab, request: string) =>
  page.requests.filter((each) => each === request).length;
const comeBack = () => document.dispatchEvent(new Event("visibilitychange"));
const asked = (page: Tab) => page.requests.filter((each) => each === "GET /api/speaker").length;
const heading = (page: Tab) => page.root.querySelector(".mine h2")?.textContent;
const status = (page: Tab) => page.root.querySelector('.mine [role="status"]')?.textContent;
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

/** An answer the test gives when it likes. */
function held() {
  let give: (answer: Answer) => void = () => {};
  const answer = new Promise<Answer>((resolve) => {
    give = resolve;
  });
  return { answer, give };
}

async function absent(routes: Record<string, Answer> = {}) {
  const page = tab("/", { "GET /api/speaker": away, ...routes });
  await until(() => status(page) === "Looking for your speaker…");
  page.clock.advance(3000);
  await until(() => status(page) === "Speaker offline");
  return page;
}

/** What a screen reader is told about a field. */
function described(input: HTMLInputElement | null | undefined) {
  const id = input?.getAttribute("aria-describedby") ?? "";
  return [input?.getAttribute("aria-invalid"), document.getElementById(id)?.textContent];
}

test("someone signed out can type a code first", async () => {
  const page = tab("/", { ...signedOut, "POST /api/join": [401] });
  await until(() => page.button("Continue with Google") !== undefined);
  expect(heading(page)).toBe("Have a speaker?");
  await page.submit("Room code", "abc234", "Join");
  await until(() => window.location.pathname === "/r/ABC234");
});

test("coming back takes one press", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "old-room"]]));
  const page = tab("/", signedOut);
  expect(page.text()).toContain("Welcome back");
  expect(page.field("Another room's code")).toBeDefined();
  await page.click("Back to your last room ABCDEF");
  expect((await page.socket()).room).toBe("old-room");
  expect(window.location.pathname).toBe("/r/ABCDEF");
  expect(page.requests).not.toContain("POST /api/join");
});

test("an owner's open room is offered with its code, not twice", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "room-1"]]));
  const room = { id: "room-1", code: "ABCDEF" };
  const page = tab("/", { "GET /api/speaker": speaker(true, false, room) });
  await until(() => page.button("Open your room") !== undefined);
  expect(heading(page)).toBe("Room ABCDEF");
  expect(status(page)).toBe("Your room is open");
  expect(page.text()).not.toContain("Back to your last room");
  expect(page.field("Room code")).toBeDefined();
  await page.click("Open your room");
  expect((await page.socket()).room).toBe("room-1");
  expect(page.requests).not.toContain("POST /api/rooms");
});

test("a speaker that needs a moment is not called offline", async () => {
  const page = tab("/", { "GET /api/speaker": away });
  const seen: string[] = [];
  const watcher = new MutationObserver(() => seen.push(page.text()));
  watcher.observe(page.root, { subtree: true, childList: true, characterData: true });
  await until(() => status(page) === "Looking for your speaker…");
  page.cloud.routes["GET /api/speaker"] = ready;
  page.clock.advance(2999);
  await settled();
  expect(asked(page)).toBe(1);
  page.clock.advance(1);
  await until(() => status(page) === "Speaker ready");
  expect(page.button("Start room")?.disabled).toBe(false);
  expect(seen.join()).not.toContain("not connected");
  watcher.disconnect();
});

test("a speaker that stays away is explained, and Check again finds it", async () => {
  const page = await absent();
  expect(heading(page)).toBe("Your speaker is not connected");
  expect(page.button("Start room")?.disabled).toBe(true);
  page.clock.advance(600_000);
  await settled();
  expect(asked(page)).toBe(2);
  page.cloud.routes["GET /api/speaker"] = ready;
  await page.click("Check again");
  await until(() => page.button("Start room")?.disabled === false);
  expect(asked(page)).toBe(3);
});

test("Check again asks once, even for a speaker that is still away", async () => {
  const page = await absent();
  await page.click("Check again");
  await settled();
  page.clock.advance(600_000);
  await settled();
  expect(asked(page)).toBe(3);
  expect(status(page)).toBe("Speaker offline");
});

test("coming back to the tab asks again about an absent speaker", async () => {
  const page = await absent();
  const late = held();
  page.cloud.routes["GET /api/speaker"] = late.answer;
  document.dispatchEvent(new Event("visibilitychange"));
  await until(() => asked(page) === 3);
  // The present state stays while asking, and nothing is asked a second time meanwhile.
  expect(status(page)).toBe("Speaker offline");
  await page.click("Check again");
  document.dispatchEvent(new Event("visibilitychange"));
  await settled();
  expect(asked(page)).toBe(3);
  late.give(ready);
  await until(() => status(page) === "Speaker ready");
});

test("coming back asks about the speaker before pairing too, and keeps what is typed", async () => {
  const page = tab("/", { "GET /api/speaker": unpaired });
  await until(() => page.field("Pairing code") != null);
  const input = page.field("Pairing code");
  if (input == null) throw new Error("No field");
  input.value = "ABCD";
  page.cloud.routes["GET /api/speaker"] = [503];
  document.dispatchEvent(new Event("visibilitychange"));
  await settled();
  expect(asked(page)).toBe(2);
  expect(page.text()).not.toContain("Something went wrong.");
  expect(page.field("Pairing code")).toBe(input);
  expect(input.value).toBe("ABCD");
  page.cloud.routes["GET /api/speaker"] = ready;
  document.dispatchEvent(new Event("visibilitychange"));
  await until(() => status(page) === "Speaker ready");
});

test("coming back asks about an open room, and a failed question says nothing", async () => {
  const room = { id: "room-1", code: "ABCDEF" };
  const page = tab("/", { "GET /api/speaker": speaker(true, false, room) });
  await until(() => page.button("Open your room") !== undefined);
  page.cloud.routes["GET /api/speaker"] = [503];
  document.dispatchEvent(new Event("visibilitychange"));
  await settled();
  expect(asked(page)).toBe(2);
  expect(status(page)).toBe("Your room is open");
  expect(page.text()).not.toContain("Something went wrong.");
  page.cloud.routes["GET /api/speaker"] = ready;
  document.dispatchEvent(new Event("visibilitychange"));
  await until(() => status(page) === "Speaker ready");
});

test("a check that fails keeps what is shown and says why", async () => {
  const page = await absent();
  page.cloud.routes["GET /api/speaker"] = [503];
  await page.click("Check again");
  await until(() => page.text().includes("Something went wrong. Try again."));
  expect(status(page)).toBe("Speaker offline");
  page.cloud.routes["GET /api/speaker"] = ready;
  await page.click("Check again");
  await until(() => status(page) === "Speaker ready");
  expect(page.text()).not.toContain("Something went wrong.");
});

test("a second try that fails can be tried again by hand", async () => {
  const page = tab("/", { "GET /api/speaker": away });
  await until(() => status(page) === "Looking for your speaker…");
  expect(page.button("Check again")).toBeUndefined();
  page.cloud.routes["GET /api/speaker"] = [503];
  page.clock.advance(3000);
  await until(() => page.text().includes("Something went wrong."));
  expect(page.text()).not.toContain("not connected");
  page.cloud.routes["GET /api/speaker"] = ready;
  await page.click("Check again");
  await until(() => status(page) === "Speaker ready");
});

test("focus moves to the heading when its button goes", async () => {
  const page = await absent();
  page.cloud.routes["GET /api/speaker"] = ready;
  page.button("Check again")?.focus();
  await page.click("Check again");
  await until(() => status(page) === "Speaker ready");
  await until(() => document.activeElement === page.root.querySelector(".mine h2"));
});

test("Check again takes the note away, so that the same failure is heard again", async () => {
  const page = await absent();
  page.cloud.routes["GET /api/speaker"] = [503];
  await page.click("Check again");
  await until(() => note(page) !== undefined);
  // Coming back is not a press, so the note stays while it asks.
  const unasked = held();
  page.cloud.routes["GET /api/speaker"] = unasked.answer;
  comeBack();
  await settled();
  expect(note(page)).toBe("Something went wrong. Try again.");
  unasked.give([503]);
  await settled();
  const late = held();
  page.cloud.routes["GET /api/speaker"] = late.answer;
  await page.click("Check again");
  await until(() => note(page) === undefined);
  late.give([503]);
  await until(() => note(page) === "Something went wrong. Try again.");
});

test("Check again stays where it is while asking after a failed second try", async () => {
  const page = tab("/", { "GET /api/speaker": away });
  await until(() => status(page) === "Looking for your speaker…");
  page.cloud.routes["GET /api/speaker"] = [503];
  page.clock.advance(3000);
  await until(() => page.button("Check again") !== undefined);
  const button = page.button("Check again");
  button?.focus();
  const late = held();
  page.cloud.routes["GET /api/speaker"] = late.answer;
  button?.click();
  await until(() => note(page) === undefined);
  expect(page.button("Check again")).toBe(button);
  expect(document.activeElement).toBe(button);
  late.give([503]);
  await until(() => note(page) !== undefined);
  expect(page.button("Check again")).toBe(button);
});

test.each([
  ["refused", [409, { refused: "service-full" }] as const, "Every room is in use."],
  ["failed", [503] as const, "Something went wrong."],
])("a check still on its way does not undo a %s Start room", async (_, refusal, words) => {
  const page = tab("/", { "GET /api/speaker": ready, "POST /api/rooms": refusal });
  await until(() => status(page) === "Speaker ready");
  const late = held();
  page.cloud.routes["GET /api/speaker"] = late.answer;
  comeBack();
  await page.click("Start room");
  await until(() => note(page)?.startsWith(words) === true);
  late.give(away);
  await settled();
  expect(status(page)).toBe("Speaker ready");
  expect(note(page)).toContain(words);
});

test("a held check that arrives after the speaker was found offline changes nothing", async () => {
  const page = tab("/", {
    "GET /api/speaker": ready,
    "POST /api/rooms": [409, { refused: "player-offline" }],
  });
  await until(() => status(page) === "Speaker ready");
  const late = held();
  page.cloud.routes["GET /api/speaker"] = late.answer;
  comeBack();
  await page.click("Start room");
  await until(() => status(page) === "Speaker offline");
  late.give(ready);
  await settled();
  expect(status(page)).toBe("Speaker offline");
});

test("Start room keeps the focus while busy and sends once", async () => {
  const late = held();
  const page = tab("/", { "GET /api/speaker": ready, "POST /api/rooms": late.answer });
  await until(() => status(page) === "Speaker ready");
  const button = page.button("Start room");
  button?.focus();
  button?.click();
  await until(() => button?.getAttribute("aria-disabled") === "true");
  expect(button?.disabled).toBe(false);
  expect(document.activeElement).toBe(button);
  button?.click();
  await settled();
  expect(sent(page, "POST /api/rooms")).toBe(1);
  late.give([503]);
  await until(() => button?.hasAttribute("aria-disabled") === false);
});

test("Pair keeps the focus while busy and sends once", async () => {
  const late = held();
  const page = tab("/", { "GET /api/speaker": unpaired, "POST /api/pair": late.answer });
  await until(() => page.field("Pairing code") != null);
  const button = page.button("Pair");
  button?.focus();
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => button?.getAttribute("aria-disabled") === "true");
  expect(button?.disabled).toBe(false);
  expect(document.activeElement).toBe(button);
  button?.click();
  await settled();
  expect(sent(page, "POST /api/pair")).toBe(1);
  late.give([409, { refused: "wrong-code" }]);
  await until(() => button?.hasAttribute("aria-disabled") === false);
});

test("a check held from before pairing does not undo it", async () => {
  const page = tab("/", { "GET /api/speaker": unpaired, "POST /api/pair": [200, {}] });
  await until(() => page.field("Pairing code") != null);
  const late = held();
  page.cloud.routes["GET /api/speaker"] = late.answer;
  comeBack();
  page.cloud.routes["GET /api/speaker"] = ready;
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => status(page)?.includes("Speaker ready") === true);
  late.give(unpaired);
  await settled();
  expect(status(page)).toContain("Speaker ready");
});

test("pairing while the player is away looks for it once more", async () => {
  const page = tab("/", { "GET /api/speaker": unpaired, "POST /api/pair": [200, {}] });
  await until(() => page.field("Pairing code") != null);
  page.cloud.routes["GET /api/speaker"] = away;
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => status(page) === "Player paired.Looking for your speaker…");
  page.clock.advance(3000);
  await until(() => status(page) === "Speaker offline");
});

test("pairing still says it worked when asking about the speaker fails", async () => {
  const page = tab("/", { "GET /api/speaker": unpaired, "POST /api/pair": [200, {}] });
  await until(() => page.field("Pairing code") != null);
  page.cloud.routes["GET /api/speaker"] = [503];
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => status(page) === "Player paired.Looking for your speaker…");
  expect(note(page)).toBe("Something went wrong. Try again.");
  expect(page.button("Check again")).toBeDefined();
});

test("Player paired goes away once a later check finds the speaker changed", async () => {
  const page = tab("/", { "GET /api/speaker": unpaired, "POST /api/pair": [200, {}] });
  await until(() => page.field("Pairing code") != null);
  page.cloud.routes["GET /api/speaker"] = ready;
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => status(page) === "Player paired.Speaker ready");
  comeBack();
  await settled();
  expect(status(page)).toBe("Player paired.Speaker ready");
  page.cloud.routes["GET /api/speaker"] = away;
  comeBack();
  await until(() => status(page) === "Speaker offline");
});

test("a room that ends before it has shown itself is forgotten", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "room-1"]]));
  const room = { id: "room-1", code: "ABCDEF" };
  const page = tab("/", { "GET /api/speaker": speaker(true, false, room) });
  await page.click("Open your room");
  (await page.socket()).drop(4004);
  await until(() => page.text().includes("The room has ended"));
  const later = tab("/", { "GET /api/speaker": ready });
  await until(() => status(later) === "Speaker ready");
  expect(later.text()).not.toContain("Back to your last room");
});

test("leaving Home cancels the second try", async () => {
  const page = tab("/", { "GET /api/speaker": away, "POST /api/join": [200, { room: "room-1" }] });
  await until(() => status(page) === "Looking for your speaker…");
  await page.submit("Room code", "ABCDEF", "Join");
  await page.socket();
  page.clock.advance(3000);
  await settled();
  expect(asked(page)).toBe(1);
});

test("signing out cancels the second try", async () => {
  const page = tab("/", { "GET /api/speaker": away, "POST /auth/sign-out": [204] });
  await until(() => status(page) === "Looking for your speaker…");
  await page.click("Sign out");
  await until(() => page.button("Continue with Google") !== undefined);
  page.clock.advance(3000);
  await settled();
  expect(asked(page)).toBe(1);
});

test("a late answer does not bring back someone who signed out in another tab", async () => {
  const late = held();
  const page = tab("/", { "GET /api/speaker": late.answer });
  await until(() => asked(page) === 1);
  const other = tab("/", { "GET /api/speaker": unpaired, "POST /auth/sign-out": [204] });
  await other.click("Sign out");
  await until(() => page.button("Continue with Google") !== undefined);
  late.give(ready);
  await settled();
  expect(page.button("Continue with Google")).toBeDefined();
  expect(page.text()).not.toContain("Signed in as");
});

test("an answer that says signed out leads there", async () => {
  const page = await absent();
  page.cloud.routes["GET /api/speaker"] = [401];
  await page.click("Check again");
  await until(() => page.button("Continue with Google") !== undefined);
  expect(page.text()).not.toContain("Signed in as");
});

test("a sign-out that fails says why and leaves nothing to be pressed twice", async () => {
  const late = held();
  const page = tab("/", {
    "GET /api/speaker": speaker(true, false, { id: "room-1", code: "ABCDEF" }),
    "POST /auth/sign-out": late.answer,
  });
  await until(() => page.button("Open your room") !== undefined);
  await page.click("Sign out");
  await until(() => page.button("Sign out")?.disabled === true);
  late.give([503]);
  await until(() => page.text().includes("Something went wrong. Try again."));
  expect(page.button("Sign out")?.disabled).toBe(false);
});

test("a full service is explained under Start room", async () => {
  const page = tab("/", {
    "GET /api/speaker": ready,
    "POST /api/rooms": [409, { refused: "service-full" }],
  });
  await page.click("Start room");
  const words = "Every room is in use. Try again later, once another room has ended.";
  await until(() => page.root.querySelector('.mine [role="alert"]')?.textContent === words);
  const inOrder = page
    .button("Start room")
    ?.compareDocumentPosition(page.root.querySelector('.mine [role="alert"]') as Element);
  expect(inOrder).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test("a refusal from the cloud is shown in plain words", async () => {
  const page = tab("/", {
    "GET /api/speaker": ready,
    "POST /api/rooms": [409, { refused: "start-failed" }],
  });
  await page.click("Start room");
  await until(() => page.text().includes("The room could not be started. Try again."));
});

test("a speaker found missing at Start room is shown offline at once", async () => {
  const page = tab("/", {
    "GET /api/speaker": ready,
    "POST /api/rooms": [409, { refused: "player-offline" }],
  });
  await page.click("Start room");
  await until(() => status(page) === "Speaker offline");
  expect(heading(page)).toBe("Your speaker is not connected");
  expect(asked(page)).toBe(1);
});

test("starting a room opens it by ID, then shows its code in the address", async () => {
  const page = tab("/", {
    "GET /api/speaker": ready,
    "POST /api/rooms": [200, { room: "room-9" }],
  });
  await page.click("Start room");
  const socket = await page.socket();
  expect(socket.room).toBe("room-9");
  socket.accept("person-1", roomView({ role: "owner", actions: ["end-room"] }));
  await until(() => window.location.pathname === "/r/ABCDEF");
  expect(localStorage.getItem("rooms")).toContain("room-9");
  expect(page.sockets).toHaveLength(1);
  await page.click("Invite");
  await page.click("Copy link");
  expect(page.copied).toEqual([`${window.location.origin}/r/ABCDEF`]);
});

test("a typed code opens its room", async () => {
  const page = tab("/", {
    "POST /api/join": [200, { room: "room-1" }],
    "GET /api/speaker": unpaired,
  });
  await page.submit("Room code", " abc def ", "Join");
  await page.socket();
  expect(page.bodies).toEqual([{ code: "ABC DEF" }]);
});

test("what is typed stays when the speaker's answer arrives", async () => {
  const late = held();
  const page = tab("/", { "GET /api/speaker": late.answer });
  const input = page.field("Room code");
  if (input == null) throw new Error("No field");
  input.value = "ABC";
  late.give(ready);
  await until(() => status(page) === "Speaker ready");
  expect(page.field("Room code")).toBe(input);
  expect(input.value).toBe("ABC");
});

test("pairing a player offers Start room", async () => {
  const page = tab("/", { "GET /api/speaker": unpaired, "POST /api/pair": [200, {}] });
  await until(() => page.field("Pairing code") != null);
  expect(page.button("Start room")).toBeUndefined();
  page.cloud.routes["GET /api/speaker"] = ready;
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => page.button("Start room") !== undefined);
  expect(status(page)).toContain("Player paired.");
  expect(page.bodies).toEqual([{ code: "ABCD2345" }]);
});

const installLine = () => `curl -fsSL ${window.location.origin}/install.sh | bash`;
const lineBox = (page: Tab) => page.root.querySelector<HTMLElement>(".mine .command");
const heard = (page: Tab) => page.root.querySelector('.install [role="status"]')?.textContent;

async function steps(browser: Parameters<typeof tab>[2] = {}) {
  const page = tab("/", { "GET /api/speaker": unpaired }, browser);
  await until(() => page.button("Copy") !== undefined);
  return page;
}

test("the install line names this site", async () => {
  const page = await steps();
  expect(lineBox(page)?.textContent).toBe(installLine());
  // It scrolls where it is long, so the keyboard has to reach it.
  expect(lineBox(page)?.tabIndex).toBe(0);
  const [first, second] = [...page.root.querySelectorAll(".mine li p")];
  expect(first?.textContent).toBe("Install the player on the Linux computer beside your speaker.");
  expect(second?.textContent).toBe("It shows a pairing code. Later, mueue status shows it again.");
  expect(second?.querySelector("code")?.textContent).toBe("mueue status");
});

test("connecting another speaker shows the install line too", async () => {
  const page = tab("/", { "GET /api/speaker": [200, { ...ready[1], pairing: "pairing-1" }] });
  await page.click("Use another speaker");
  await page.click("Continue", "dialog");
  await until(() => page.button("Copy") !== undefined);
  expect(lineBox(page)?.textContent).toBe(installLine());
});

test("copying says so, and the words come back after 2 seconds", async () => {
  const page = await steps();
  expect(heard(page)).toBe("");
  await page.click("Copy");
  await until(() => page.button("Copied") !== undefined);
  expect(page.copied).toEqual([installLine()]);
  expect(heard(page)).toBe("Copied");
  page.clock.advance(1500);
  await page.click("Copied");
  await settled();
  // The second press starts the 2 seconds again.
  page.clock.advance(1999);
  await settled();
  expect(page.button("Copied")).toBeDefined();
  page.clock.advance(1);
  await until(() => page.button("Copy") !== undefined);
  expect(heard(page)).toBe("");
});

test("where copying is refused the line is selected", async () => {
  const page = await steps({ isCopyRefused: true });
  await page.click("Copy");
  const words = "Couldn't copy. The line is selected.";
  await until(() => heard(page) === words);
  expect(window.getSelection()?.toString()).toBe(installLine());
  expect(page.button("Copy")).toBeDefined();
  // A screen reader reads only what changes, so a second press empties the words first.
  const said: (string | undefined)[] = [];
  const watcher = new MutationObserver(() => said.push(heard(page)));
  const options = { subtree: true, childList: true, characterData: true };
  watcher.observe(page.root, options);
  await page.click("Copy");
  await until(() => said.at(-1) === words);
  expect(said).toContain("");
  watcher.disconnect();
});

test("a wrong pairing code is explained at its field", async () => {
  const page = tab("/", {
    "GET /api/speaker": unpaired,
    "POST /api/pair": [409, { refused: "wrong-code" }],
  });
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => page.field("Pairing code")?.getAttribute("aria-invalid") === "true");
  expect(described(page.field("Pairing code"))).toEqual([
    "true",
    "That code is not right. Use the newest one the player shows.",
  ]);
  expect(page.field("Pairing code")?.value).toBe("ABCD2345");
  expect(page.field("Room code")?.hasAttribute("aria-invalid")).toBe(false);
});

test("pairing again after a lost answer finds the player paired", async () => {
  const page = tab("/", {
    "GET /api/speaker": unpaired,
    "POST /api/pair": [409, { refused: "wrong-code" }],
  });
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => page.text().includes("That code is not right."));
  page.cloud.routes["GET /api/speaker"] = ready;
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => page.button("Start room") !== undefined);
  await until(() => page.text().includes("Player paired."));
  expect(page.text()).not.toContain("That code is not right.");
});

test("signing out in one tab closes the other", async () => {
  const room = tab("/r/ABCDEF", { "POST /api/join": [200, { room: "room-1" }] });
  const socket = await room.socket();
  socket.accept();
  await until(() => room.button("Search") !== undefined);
  const home = tab("/", { "GET /api/speaker": unpaired, "POST /auth/sign-out": [204] });
  await home.click("Sign out");
  await until(() => socket.isClosed);
  await until(() => room.button("Continue with Google") !== undefined);
  await until(() => home.button("Continue with Google") !== undefined);
  expect(home.requests).toContain("POST /auth/sign-out");
  expect(localStorage.getItem("rooms")).toBeNull();
  expect(home.text()).not.toContain("Back to your last room");
  room.clock.advance(600_000);
  expect(room.sockets).toHaveLength(1);
});

test("a failed Google sign-in says so beside the button", async () => {
  const page = tab("/?sign-in=failed", signedOut);
  await until(() => page.button("Continue with Google") !== undefined);
  expect(page.root.querySelector(".mine")?.textContent).toContain("Sign-in failed. Try again.");
});

test("a failed first load can be tried again from the speaker panel", async () => {
  const page = tab("/", { "GET /api/speaker": [503] });
  await until(() => page.button("Try again") !== undefined);
  expect(page.root.querySelector(".mine")?.textContent).toContain("Something went wrong.");
  page.cloud.routes["GET /api/speaker"] = ready;
  await page.click("Try again");
  await until(() => status(page) === "Speaker ready");
  expect(page.text()).not.toContain("Something went wrong.");
});

test("a refused code is shown in the field with the reason", () => {
  const root = document.createElement("div");
  document.body.append(root);
  const environment = {
    fetch: () => new Promise<Response>(() => {}),
    storage: localStorage,
    channel: { announceSignOut() {}, onSignedOut: () => () => {}, close() {} },
  } as unknown as Environment;
  const refusal = { code: "ZZZZZZ", reason: "no-such-room" };
  render(<HomePage environment={environment} open={() => {}} refusal={refusal} />, root);
  const input = root.querySelector("input");
  expect(input?.value).toBe("ZZZZZZ");
  expect(described(input)).toEqual(["true", "No open room has this code. Check it and try again."]);
  render(null, root);
  root.remove();
});

test("going back from a room takes Home's own colour again", async () => {
  const page = tab("/", { "GET /api/speaker": ready, "POST /api/rooms": [200, { room: "r" }] });
  page.cloud.pixels = new Uint8ClampedArray(
    Array.from({ length: 48 * 27 }, () => [200, 30, 30, 255]).flat(),
  );
  await page.click("Start room");
  const socket = await page.socket();
  socket.accept("person-1", roomView({ current: play({ title: "Red Song" }) }));
  await until(() => window.location.pathname === "/r/ABCDEF");
  await until(() => document.documentElement.style.getPropertyValue("--h") === "28");
  // The app starts listening for Back only after its first paint.
  await new Promise((resolve) => setTimeout(resolve, 50));
  window.history.replaceState(null, "", "/");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await until(() => document.documentElement.style.getPropertyValue("--h") === "195");
});

const paired = (pairing: string, room: Room | null = null, isWaiting = room === null): Answer => [
  200,
  { isPaired: true, isWaiting, room, pairing },
];
const old = paired("pairing-1");
const ownRoom = { id: "room-1", code: "ABCDEF" };
const inRoom = paired("pairing-1", ownRoom);
const freed: Answer = [200, { isPaired: false, isWaiting: false, room: null, pairing: null }];
const changed: Answer = [409, { refused: "stale-confirmation" }];
const dialog = (page: Tab) => page.root.querySelector<HTMLDialogElement>("dialog[open]");
const onHeading = (page: Tab) => document.activeElement === page.root.querySelector(".mine h2");
const offered = (page: Tab) =>
  ["Use another speaker", "Unpair"].filter((name) => page.button(name) !== undefined);

/** Home with a paired speaker and an open room that this browser remembers. */
async function owner(routes: Record<string, Answer | Promise<Answer>> = {}) {
  localStorage.setItem("rooms", JSON.stringify([[ownRoom.code, ownRoom.id]]));
  const page = tab("/", { "GET /api/speaker": inRoom, ...routes });
  await until(() => page.button("Unpair") !== undefined);
  return page;
}

/** As far as the steps for the new speaker. */
async function moving(routes: Record<string, Answer | Promise<Answer>> = {}) {
  const page = await owner(routes);
  await page.click("Use another speaker");
  await page.click("Continue", "dialog");
  await until(() => heading(page) === "Connect another speaker");
  return page;
}

test("another speaker is asked about first, then paired with its code", async () => {
  const page = await owner({ "POST /api/replace-player": [200, {}] });
  await page.click("Use another speaker");
  await until(() => dialog(page) !== null);
  expect(dialog(page)?.querySelector("h2")?.textContent).toBe("Use another speaker?");
  expect(dialog(page)?.querySelector("p")?.textContent).toBe(
    "This ends your open room, if you have one, and disconnects the speaker you use now.",
  );
  await page.click("Continue", "dialog");
  await until(() => heading(page) === "Connect another speaker");
  expect(dialog(page)).toBeNull();
  await until(() => onHeading(page));
  expect(page.requests.filter((each) => each.startsWith("POST"))).toEqual([]);
  page.cloud.routes["GET /api/speaker"] = paired("pairing-2");
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => status(page) === "Player paired.Speaker ready");
  expect(heading(page)).toBe("Start a room");
  expect(page.bodies).toEqual([{ code: "ABCD2345", pairing: "pairing-1", room: "room-1" }]);
  expect(offered(page)).toEqual(["Use another speaker", "Unpair"]);
  await until(() => onHeading(page));
});

test("keeping the speaker sends nothing", async () => {
  const page = await moving();
  await page.click("Keep the speaker I have");
  await until(() => heading(page) === "Room ABCDEF");
  expect(status(page)).toBe("Your room is open");
  expect(page.requests.filter((each) => each.startsWith("POST"))).toEqual([]);
  await until(() => onHeading(page));
});

test("a wrong code for another speaker keeps the old one and its room", async () => {
  const page = await moving({ "POST /api/replace-player": [409, { refused: "wrong-code" }] });
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => page.field("Pairing code")?.getAttribute("aria-invalid") === "true");
  expect(described(page.field("Pairing code"))[1]).toBe(
    "That code is not right. Use the newest one the player shows.",
  );
  expect(page.field("Pairing code")?.value).toBe("ABCD2345");
  expect(heading(page)).toBe("Connect another speaker");
  expect(localStorage.getItem("rooms")).toContain("room-1");
  await page.click("Keep the speaker I have");
  await until(() => heading(page) === "Room ABCDEF");
});

test("unpairing is asked about first, then shows the pairing steps", async () => {
  const late = held();
  const page = await owner({ "POST /api/unpair-player": late.answer });
  await page.click("Unpair");
  await until(() => dialog(page) !== null);
  expect(dialog(page)?.querySelector("h2")?.textContent).toBe("Unpair this speaker?");
  expect(dialog(page)?.querySelector("p")?.textContent).toBe(
    "This ends your open room, if you have one. The speaker goes back to showing a pairing code.",
  );
  expect(sent(page, "POST /api/unpair-player")).toBe(0);
  await page.click("Unpair", "dialog");
  const buttons = () => [...(dialog(page)?.querySelectorAll("button") ?? [])];
  await until(() => buttons().every((each) => each.getAttribute("aria-disabled") === "true"));
  expect(buttons().map((each) => each.disabled)).toEqual([false, false]);
  for (const button of buttons()) button.click();
  await settled();
  expect(dialog(page)).not.toBeNull();
  expect(sent(page, "POST /api/unpair-player")).toBe(1);
  page.cloud.routes["GET /api/speaker"] = freed;
  late.give([200, {}]);
  await until(() => heading(page) === "Connect your speaker");
  expect(dialog(page)).toBeNull();
  expect(status(page)).toBe("Speaker unpaired.");
  expect(page.bodies).toEqual([{ pairing: "pairing-1", room: "room-1" }]);
  await until(() => onHeading(page));
});

test("a change made meanwhile is shown, and nothing is lost", async () => {
  const page = await owner({ "GET /api/speaker": old, "POST /api/unpair-player": changed });
  await page.click("Unpair");
  // A room started elsewhere after the question: what was seen then is what is sent.
  page.cloud.routes["GET /api/speaker"] = inRoom;
  comeBack();
  await until(() => heading(page) === "Room ABCDEF");
  await page.click("Unpair", "dialog");
  const words = "Something has changed. Check it, then try again.";
  await until(() => note(page) === words);
  expect(page.bodies).toEqual([{ pairing: "pairing-1", room: null }]);
  expect(dialog(page)).toBeNull();
  expect(heading(page)).toBe("Room ABCDEF");
  expect(localStorage.getItem("rooms")).toContain("room-1");

  page.cloud.routes["POST /api/replace-player"] = changed;
  await page.click("Use another speaker");
  await page.click("Continue", "dialog");
  await until(() => page.field("Pairing code") != null);
  page.cloud.routes["GET /api/speaker"] = paired("pairing-2");
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => note(page) === words);
  expect(heading(page)).toBe("Start a room");
  expect(status(page)).toBe("Speaker ready");
  // This time the cloud says that no room is open any more.
  expect(localStorage.getItem("rooms")).not.toContain("room-1");
});

test.each([
  ["none", freed, "Connect your speaker"],
  ["another one", paired("pairing-2"), "Start a room"],
])("a lost answer is looked up: unpaired, and %s is there", async (_, now, then) => {
  const page = await owner({ "POST /api/unpair-player": [503] });
  await page.click("Unpair");
  page.cloud.routes["GET /api/speaker"] = now;
  await page.click("Unpair", "dialog");
  await until(() => heading(page) === then);
  expect(status(page)).toContain("Speaker unpaired.");
  expect(dialog(page)).toBeNull();
});

test("a lost answer is looked up: an unpairing that did not happen can be tried again", async () => {
  const page = await owner({ "POST /api/unpair-player": [503] });
  await page.click("Unpair");
  await page.click("Unpair", "dialog");
  const failure = () => dialog(page)?.querySelector('[role="alert"]')?.textContent;
  await until(() => failure() === "Something went wrong. Try again.");
  page.cloud.routes["POST /api/unpair-player"] = [200, {}];
  page.cloud.routes["GET /api/speaker"] = freed;
  await page.click("Unpair", "dialog");
  await until(() => status(page) === "Speaker unpaired.");
});

test("a lost answer is looked up: the new speaker is found paired", async () => {
  const page = await moving({ "POST /api/replace-player": [503] });
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => note(page) === undefined && page.field("Pairing code") != null);
  await until(() => described(page.field("Pairing code"))[1] !== undefined);
  expect(described(page.field("Pairing code"))[1]).toBe("Something went wrong. Try again.");
  page.cloud.routes["GET /api/speaker"] = paired("pairing-2");
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => status(page) === "Player paired.Speaker ready");
  expect(localStorage.getItem("rooms")).not.toContain("room-1");
});

test.each(["Use another speaker", "Unpair"])(
  "the ended room is not offered again: %s",
  async (name) => {
    const page = await owner({
      "POST /api/replace-player": [200, {}],
      "POST /api/unpair-player": [200, {}],
    });
    await page.click(name);
    const replaces = name === "Use another speaker";
    if (replaces) await page.click("Continue", "dialog");
    page.cloud.routes["GET /api/speaker"] = replaces ? paired("pairing-2") : freed;
    if (replaces) await page.submit("Pairing code", "ABCD2345", "Pair");
    else await page.click("Unpair", "dialog");
    await until(() => status(page)?.includes(replaces ? "Player paired." : "unpaired.") === true);
    expect(page.text()).not.toContain("Back to your last room");
    expect(localStorage.getItem("rooms")).not.toContain("room-1");
  },
);

test("coming back while typing the new code keeps it", async () => {
  const page = await moving();
  const input = page.field("Pairing code");
  if (input == null) throw new Error("No field");
  input.value = "ABCD";
  for (const answer of [[503], paired("pairing-1", null, false), old] as Answer[]) {
    page.cloud.routes["GET /api/speaker"] = answer;
    comeBack();
    await settled();
    expect(page.field("Pairing code")).toBe(input);
    expect(input.value).toBe("ABCD");
    expect(heading(page)).toBe("Connect another speaker");
    expect(page.text()).not.toContain("Something went wrong.");
  }
});

test.each([
  ["Use another speaker", "Use another speaker?"],
  ["Unpair", "Unpair this speaker?"],
])("both questions keep and return the focus: %s", async (name, question) => {
  const page = await owner();
  const opener = page.button(name);
  await page.click(name);
  await until(() => dialog(page)?.open === true);
  expect(dialog(page)?.querySelector("h2")?.textContent).toBe(question);
  await page.click("Cancel", "dialog");
  await until(() => dialog(page) === null);
  expect(document.activeElement).toBe(opener);
});

test("both questions keep and return the focus: its button may be gone by then", async () => {
  const page = await owner();
  await page.click("Unpair");
  await until(() => dialog(page) !== null);
  dialog(page)?.querySelector("button")?.focus();
  page.cloud.routes["GET /api/speaker"] = freed;
  comeBack();
  await until(() => heading(page) === "Connect your speaker");
  await page.click("Cancel", "dialog");
  await until(() => onHeading(page));
});

test("without a pairing from the cloud neither is offered", async () => {
  const page = tab("/", { "GET /api/speaker": ready });
  await until(() => status(page) === "Speaker ready");
  expect(offered(page)).toEqual([]);
  page.cloud.routes["GET /api/speaker"] = old;
  comeBack();
  await until(() => offered(page).length === 2);
});

// A right code can expire while the confirmed room is closing: the room is gone all the same.
test("a code refused after the room had ended shows no room, and a new code still works", async () => {
  const page = await moving({ "POST /api/replace-player": [409, { refused: "wrong-code" }] });
  page.cloud.routes["GET /api/speaker"] = old;
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => page.field("Pairing code")?.getAttribute("aria-invalid") === "true");
  expect(localStorage.getItem("rooms")).not.toContain("room-1");
  page.cloud.routes["POST /api/replace-player"] = [200, {}];
  page.cloud.routes["GET /api/speaker"] = paired("pairing-2");
  await page.submit("Pairing code", "WXYZ6789", "Pair");
  await until(() => status(page) === "Player paired.Speaker ready");
  expect(page.bodies.at(-1)).toEqual({ code: "WXYZ6789", pairing: "pairing-1", room: "room-1" });
  expect(page.text()).not.toContain("ABCDEF");
});

// The cloud can close the room and then fail before it changes the pairing.
test("a failed unpair shows that the room has ended, and can still be tried again", async () => {
  const page = await owner({ "POST /api/unpair-player": [503] });
  await page.click("Unpair");
  page.cloud.routes["GET /api/speaker"] = old;
  await page.click("Unpair", "dialog");
  await until(() => heading(page) === "Start a room");
  expect(dialog(page)?.querySelector('[role="alert"]')?.textContent).toBe(
    "Something went wrong. Try again.",
  );
  expect(localStorage.getItem("rooms")).not.toContain("room-1");
  await page.click("Unpair", "dialog");
  await until(() => sent(page, "POST /api/unpair-player") === 2);
  expect(page.bodies.at(-1)).toEqual({ pairing: "pairing-1", room: "room-1" });
  await until(() => dialog(page)?.querySelector("[aria-disabled]") === null);
  await page.click("Cancel", "dialog");
  await until(() => dialog(page) === null);
  expect(page.button("Open your room")).toBeUndefined();
  expect(page.text()).not.toContain("Back to your last room");
});

test("a failed replacement shows that the room has ended", async () => {
  const page = await moving({ "POST /api/replace-player": [503] });
  page.cloud.routes["GET /api/speaker"] = old;
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => described(page.field("Pairing code"))[1] !== undefined);
  expect(localStorage.getItem("rooms")).not.toContain("room-1");
  await page.click("Keep the speaker I have");
  await until(() => heading(page) === "Start a room");
});

// A cloud from before a rollout names no pairing, which is no sign of another one.
test("a reading without a pairing does not pass for an unpairing", async () => {
  const page = await owner({ "POST /api/unpair-player": [503] });
  await page.click("Unpair");
  page.cloud.routes["GET /api/speaker"] = speaker(true, false, ownRoom);
  await page.click("Unpair", "dialog");
  await until(() => dialog(page)?.querySelector('[role="alert"]') != null);
  expect(status(page)).toBe("Your room is open");
  expect(localStorage.getItem("rooms")).toContain("room-1");
});

test.each([
  ["the speaker is still paired", old, "Connect another speaker"],
  ["the speaker is gone", freed, "Connect your speaker"],
])("a room found ended on coming back is forgotten: %s", async (_, now, then) => {
  const page = await moving();
  page.cloud.routes["GET /api/speaker"] = now;
  comeBack();
  await until(() => !localStorage.getItem("rooms")?.includes("room-1"));
  await until(() => heading(page) === then);
  expect(page.text()).not.toContain("Back to your last room");
});

test("Escape is held back while unpairing, and a dialog closed anyway leaves a busy button", async () => {
  const late = held();
  const page = await owner({ "POST /api/unpair-player": late.answer });
  await page.click("Unpair");
  await until(() => dialog(page) !== null);
  const pressEscape = () => {
    const pressed = new Event("cancel", { cancelable: true });
    dialog(page)?.dispatchEvent(pressed);
    return pressed.defaultPrevented;
  };
  expect(pressEscape()).toBe(false);
  await page.click("Unpair", "dialog");
  await until(() => pressEscape());
  // A second press of Escape closes it all the same in some browsers.
  dialog(page)?.close();
  await until(() => dialog(page) === null);
  expect(page.button("Unpair")?.getAttribute("aria-disabled")).toBe("true");
  page.cloud.routes["GET /api/speaker"] = freed;
  late.give([200, {}]);
  await until(() => status(page) === "Speaker unpaired.");
});

// The browser closes a dialog on Escape whatever the page would like.
test("a question closed by Escape while unpairing still says what happened", async () => {
  const late = held();
  const page = await owner({ "POST /api/unpair-player": late.answer });
  await page.click("Unpair");
  await page.click("Unpair", "dialog");
  await settled();
  dialog(page)?.close();
  await until(() => dialog(page) === null);
  late.give([503]);
  await until(() => note(page) === "Something went wrong. Try again.");
  page.cloud.routes["POST /api/unpair-player"] = [200, {}];
  await page.click("Unpair");
  await until(() => dialog(page) !== null);
});
