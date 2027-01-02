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

type Room = { id: string; code: string; turn?: number };
const speaker = (pairing: string, name: string | null, more: object = {}) => ({
  pairing,
  name,
  isWaiting: true,
  room: null as Room | null,
  sleeping: null as Room | null,
  ...more,
});
type Speakers = readonly ReturnType<typeof speaker>[];
const lists = (...speakers: Speakers): Answer => [200, { speakers }];
const it = speaker("p1", "IT");
const living = speaker("p2", "Living room");
const itAway = { ...it, isWaiting: false };
const ownRoom = { id: "room-1", code: "ABCDEF" };
const itOpen = { ...it, isWaiting: false, room: ownRoom };
const livingOpen = { ...living, isWaiting: false, room: { id: "room-2", code: "GHJKMN" } };
const unpaired = lists();
const ready = lists(it);
const away = lists(itAway);
const signedOut: Record<string, Answer> = { "GET /api/me": [401] };

const paired: Answer = [200, { pairing: "p1" }];

type Tab = ReturnType<typeof tab>;
const note = (page: Tab) => page.root.querySelector('.mine [role="alert"]')?.textContent;
const sent = (page: Tab, request: string) =>
  page.requests.filter((each) => each === request).length;
const comeBack = () => document.dispatchEvent(new Event("visibilitychange"));
const asked = (page: Tab) => page.requests.filter((each) => each === "GET /api/speakers").length;
const heading = (page: Tab) => page.root.querySelector(".mine h2")?.textContent;
const notice = (page: Tab) => page.root.querySelector('.mine [role="status"] .done')?.textContent;
const states = (page: Tab) =>
  [...page.root.querySelectorAll(".card .state")].map((each) => each.textContent);
/** What the cards say, such as "IT: Ready". */
const status = (page: Tab) => states(page).join(", ");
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
  const page = tab("/", { "GET /api/speakers": away, ...routes });
  await until(() => status(page) === "IT: Looking for it…");
  page.clock.advance(3000);
  await until(() => status(page) === "IT: Not connected");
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

test("the last room is called by its name, if it has one", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "old-room", "IT"]]));
  const page = tab("/", signedOut);
  expect(page.text()).not.toContain("ABCDEF");
  await page.click("Back to your last room IT");
  expect((await page.socket()).room).toBe("old-room");
});

test("an owner's open room is offered with its code, not twice", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "room-1"]]));
  const page = tab("/", { "GET /api/speakers": lists(itOpen) });
  await until(() => page.button("Open") !== undefined);
  expect(heading(page)).toBe("Your speaker");
  expect(status(page)).toBe("IT: Room open");
  expect(page.text()).not.toContain("Back to your last room");
  expect(page.field("Room code")).toBeDefined();
  await page.click("Open");
  expect((await page.socket()).room).toBe("room-1");
  expect(page.requests).not.toContain("POST /api/rooms");
});

test("a speaker that needs a moment is not called offline", async () => {
  const page = tab("/", { "GET /api/speakers": away });
  const seen: string[] = [];
  const watcher = new MutationObserver(() => seen.push(page.text()));
  watcher.observe(page.root, { subtree: true, childList: true, characterData: true });
  await until(() => status(page) === "IT: Looking for it…");
  page.cloud.routes["GET /api/speakers"] = ready;
  page.clock.advance(2999);
  await settled();
  expect(asked(page)).toBe(1);
  page.clock.advance(1);
  await until(() => status(page) === "IT: Ready");
  expect(page.button("Start")?.disabled).toBe(false);
  expect(seen.join()).not.toContain("not connected");
  watcher.disconnect();
});

test("a speaker that stays away is explained, and Check again finds it", async () => {
  const page = await absent();
  expect(page.text()).toContain("Check that its computer is on, online, and running the player.");
  expect(page.button("Start")?.disabled).toBe(true);
  page.clock.advance(600_000);
  await settled();
  expect(asked(page)).toBe(2);
  page.cloud.routes["GET /api/speakers"] = ready;
  await page.click("Check again");
  await until(() => page.button("Start")?.disabled === false);
  expect(asked(page)).toBe(3);
});

test("Check again asks once, even for a speaker that is still away", async () => {
  const page = await absent();
  await page.click("Check again");
  await settled();
  page.clock.advance(600_000);
  await settled();
  expect(asked(page)).toBe(3);
  expect(status(page)).toBe("IT: Not connected");
});

test("coming back to the tab asks again about an absent speaker", async () => {
  const page = await absent();
  const late = held();
  page.cloud.routes["GET /api/speakers"] = late.answer;
  document.dispatchEvent(new Event("visibilitychange"));
  await until(() => asked(page) === 3);
  // The present state stays while asking, and nothing is asked a second time meanwhile.
  expect(status(page)).toBe("IT: Not connected");
  await page.click("Check again");
  document.dispatchEvent(new Event("visibilitychange"));
  await settled();
  expect(asked(page)).toBe(3);
  late.give(ready);
  await until(() => status(page) === "IT: Ready");
});

test("coming back asks about the speaker before pairing too, and keeps what is typed", async () => {
  const page = tab("/", { "GET /api/speakers": unpaired });
  await until(() => page.field("Pairing code") != null);
  const input = page.field("Pairing code");
  if (input == null) throw new Error("No field");
  input.value = "ABCD";
  page.cloud.routes["GET /api/speakers"] = [503];
  document.dispatchEvent(new Event("visibilitychange"));
  await settled();
  expect(asked(page)).toBe(2);
  expect(page.text()).not.toContain("Something went wrong.");
  expect(page.field("Pairing code")).toBe(input);
  expect(input.value).toBe("ABCD");
  page.cloud.routes["GET /api/speakers"] = ready;
  document.dispatchEvent(new Event("visibilitychange"));
  await until(() => status(page) === "IT: Ready");
});

test("coming back asks about an open room, and a failed question says nothing", async () => {
  const page = tab("/", { "GET /api/speakers": lists(itOpen) });
  await until(() => page.button("Open") !== undefined);
  page.cloud.routes["GET /api/speakers"] = [503];
  document.dispatchEvent(new Event("visibilitychange"));
  await settled();
  expect(asked(page)).toBe(2);
  expect(status(page)).toBe("IT: Room open");
  expect(page.text()).not.toContain("Something went wrong.");
  page.cloud.routes["GET /api/speakers"] = ready;
  document.dispatchEvent(new Event("visibilitychange"));
  await until(() => status(page) === "IT: Ready");
});

test("a check that fails keeps what is shown and says why", async () => {
  const page = await absent();
  page.cloud.routes["GET /api/speakers"] = [503];
  await page.click("Check again");
  await until(() => page.text().includes("Something went wrong. Try again."));
  expect(status(page)).toBe("IT: Not connected");
  page.cloud.routes["GET /api/speakers"] = ready;
  await page.click("Check again");
  await until(() => status(page) === "IT: Ready");
  expect(page.text()).not.toContain("Something went wrong.");
});

test("a second try that fails can be tried again by hand", async () => {
  const page = tab("/", { "GET /api/speakers": away });
  await until(() => status(page) === "IT: Looking for it…");
  expect(page.button("Check again")).toBeUndefined();
  page.cloud.routes["GET /api/speakers"] = [503];
  page.clock.advance(3000);
  await until(() => page.text().includes("Something went wrong."));
  expect(page.text()).not.toContain("not connected");
  page.cloud.routes["GET /api/speakers"] = ready;
  await page.click("Check again");
  await until(() => status(page) === "IT: Ready");
});

test("focus moves to the heading when its button goes", async () => {
  const page = await absent();
  page.cloud.routes["GET /api/speakers"] = ready;
  page.button("Check again")?.focus();
  await page.click("Check again");
  await until(() => status(page) === "IT: Ready");
  await until(() => document.activeElement === page.root.querySelector(".mine h2"));
});

test("Check again takes the note away, so that the same failure is heard again", async () => {
  const page = await absent();
  page.cloud.routes["GET /api/speakers"] = [503];
  await page.click("Check again");
  await until(() => note(page) !== undefined);
  // Coming back is not a press, so the note stays while it asks.
  const unasked = held();
  page.cloud.routes["GET /api/speakers"] = unasked.answer;
  comeBack();
  await settled();
  expect(note(page)).toBe("Something went wrong. Try again.");
  unasked.give([503]);
  await settled();
  const late = held();
  page.cloud.routes["GET /api/speakers"] = late.answer;
  await page.click("Check again");
  await until(() => note(page) === undefined);
  late.give([503]);
  await until(() => note(page) === "Something went wrong. Try again.");
});

test("Check again stays where it is while asking after a failed second try", async () => {
  const page = tab("/", { "GET /api/speakers": away });
  await until(() => status(page) === "IT: Looking for it…");
  page.cloud.routes["GET /api/speakers"] = [503];
  page.clock.advance(3000);
  await until(() => page.button("Check again") !== undefined);
  const button = page.button("Check again");
  button?.focus();
  const late = held();
  page.cloud.routes["GET /api/speakers"] = late.answer;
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
  const page = tab("/", { "GET /api/speakers": ready, "POST /api/rooms": refusal });
  await until(() => status(page) === "IT: Ready");
  const late = held();
  page.cloud.routes["GET /api/speakers"] = late.answer;
  comeBack();
  page.cloud.routes["GET /api/speakers"] = ready;
  await page.click("Start");
  await until(() => note(page)?.startsWith(words) === true);
  late.give(away);
  await settled();
  expect(status(page)).toBe("IT: Ready");
  expect(note(page)).toContain(words);
});

test("a held check that arrives after the speaker was found offline changes nothing", async () => {
  const page = tab("/", {
    "GET /api/speakers": ready,
    "POST /api/rooms": [409, { refused: "player-offline" }],
  });
  await until(() => status(page) === "IT: Ready");
  const late = held();
  page.cloud.routes["GET /api/speakers"] = late.answer;
  comeBack();
  page.cloud.routes["GET /api/speakers"] = away;
  await page.click("Start");
  await until(() => note(page) === "The speaker is offline.");
  late.give(ready);
  await settled();
  expect(status(page)).toBe("IT: Not connected");
});

test("Start room keeps the focus while busy and sends once", async () => {
  const late = held();
  const page = tab("/", { "GET /api/speakers": ready, "POST /api/rooms": late.answer });
  await until(() => status(page) === "IT: Ready");
  const button = page.button("Start");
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
  const page = tab("/", { "GET /api/speakers": unpaired, "POST /api/pair": late.answer });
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
  const page = tab("/", { "GET /api/speakers": unpaired, "POST /api/pair": paired });
  await until(() => page.field("Pairing code") != null);
  const late = held();
  page.cloud.routes["GET /api/speakers"] = late.answer;
  comeBack();
  page.cloud.routes["GET /api/speakers"] = ready;
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => status(page) === "IT: Ready");
  late.give(unpaired);
  await settled();
  expect(status(page)).toContain("IT: Ready");
});

test("pairing while the player is away looks for it once more", async () => {
  const page = tab("/", { "GET /api/speakers": unpaired, "POST /api/pair": paired });
  await until(() => page.field("Pairing code") != null);
  page.cloud.routes["GET /api/speakers"] = away;
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => status(page) === "IT: Looking for it…");
  expect(notice(page)).toBe("Player paired.");
  page.clock.advance(3000);
  await until(() => status(page) === "IT: Not connected");
});

test("pairing still says it worked when asking about the speaker fails", async () => {
  const page = tab("/", { "GET /api/speakers": unpaired, "POST /api/pair": paired });
  await until(() => page.field("Pairing code") != null);
  page.cloud.routes["GET /api/speakers"] = [503];
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => status(page) === "Speaker: Looking for it…");
  expect(notice(page)).toBe("Player paired.");
  expect(note(page)).toBe("Something went wrong. Try again.");
  expect(page.button("Check again")).toBeDefined();
});

test("Player paired goes away once a later check finds the speaker changed", async () => {
  const page = tab("/", { "GET /api/speakers": unpaired, "POST /api/pair": paired });
  await until(() => page.field("Pairing code") != null);
  page.cloud.routes["GET /api/speakers"] = ready;
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => status(page) === "IT: Ready");
  comeBack();
  await settled();
  expect(notice(page)).toBe("Player paired.");
  page.cloud.routes["GET /api/speakers"] = away;
  comeBack();
  await until(() => status(page) === "IT: Not connected");
  expect(notice(page)).toBeUndefined();
});

test("a room that ends before it has shown itself is forgotten", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "room-1"]]));
  const page = tab("/", { "GET /api/speakers": lists(itOpen) });
  await page.click("Open");
  (await page.socket()).drop(4004);
  await until(() => page.text().includes("The room has ended"));
  const later = tab("/", { "GET /api/speakers": ready });
  await until(() => status(later) === "IT: Ready");
  expect(later.text()).not.toContain("Back to your last room");
});

test("leaving Home cancels the second try", async () => {
  const page = tab("/", { "GET /api/speakers": away, "POST /api/join": [200, { room: "room-1" }] });
  await until(() => status(page) === "IT: Looking for it…");
  await page.submit("Room code", "ABCDEF", "Join");
  await page.socket();
  page.clock.advance(3000);
  await settled();
  expect(asked(page)).toBe(1);
});

test("signing out cancels the second try", async () => {
  const page = tab("/", { "GET /api/speakers": away, "POST /auth/sign-out": [204] });
  await until(() => status(page) === "IT: Looking for it…");
  await page.click("Sign out");
  await until(() => page.button("Continue with Google") !== undefined);
  page.clock.advance(3000);
  await settled();
  expect(asked(page)).toBe(1);
});

test("a late answer does not bring back someone who signed out in another tab", async () => {
  const late = held();
  const page = tab("/", { "GET /api/speakers": late.answer });
  await until(() => asked(page) === 1);
  const other = tab("/", { "GET /api/speakers": unpaired, "POST /auth/sign-out": [204] });
  await other.click("Sign out");
  await until(() => page.button("Continue with Google") !== undefined);
  late.give(ready);
  await settled();
  expect(page.button("Continue with Google")).toBeDefined();
  expect(page.text()).not.toContain("Signed in as");
});

test("an answer that says signed out leads there", async () => {
  const page = await absent();
  page.cloud.routes["GET /api/speakers"] = [401];
  await page.click("Check again");
  await until(() => page.button("Continue with Google") !== undefined);
  expect(page.text()).not.toContain("Signed in as");
});

test("a sign-out that fails says why and leaves nothing to be pressed twice", async () => {
  const late = held();
  const page = tab("/", {
    "GET /api/speakers": lists(itOpen),
    "POST /auth/sign-out": late.answer,
  });
  await until(() => page.button("Open") !== undefined);
  await page.click("Sign out");
  await until(() => page.button("Sign out")?.disabled === true);
  late.give([503]);
  await until(() => page.text().includes("Something went wrong. Try again."));
  expect(page.button("Sign out")?.disabled).toBe(false);
});

test("a full service is explained under Start room", async () => {
  const page = tab("/", {
    "GET /api/speakers": ready,
    "POST /api/rooms": [409, { refused: "service-full" }],
  });
  await page.click("Start");
  const words = "Every room is in use. Try again later, once another room has ended.";
  await until(() => page.root.querySelector('.mine [role="alert"]')?.textContent === words);
  const inOrder = page
    .button("Start")
    ?.compareDocumentPosition(page.root.querySelector('.mine [role="alert"]') as Element);
  expect(inOrder).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test("a refusal from the cloud is shown in plain words", async () => {
  const page = tab("/", {
    "GET /api/speakers": ready,
    "POST /api/rooms": [409, { refused: "start-failed" }],
  });
  await page.click("Start");
  await until(() => page.text().includes("The room could not be started. Try again."));
});

test("a speaker found missing at Start is shown offline at once", async () => {
  const page = tab("/", {
    "GET /api/speakers": ready,
    "POST /api/rooms": [409, { refused: "player-offline" }],
  });
  await until(() => status(page) === "IT: Ready");
  page.cloud.routes["GET /api/speakers"] = away;
  await page.click("Start");
  await until(() => status(page) === "IT: Not connected");
  expect(page.text()).toContain("Check that its computer is on, online, and running the player.");
  expect(asked(page)).toBe(2);
});

test("starting a room opens it by ID, then shows its code in the address", async () => {
  const page = tab("/", {
    "GET /api/speakers": ready,
    "POST /api/rooms": [200, { room: "room-9" }],
  });
  await page.click("Start");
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
    "GET /api/speakers": unpaired,
  });
  await page.submit("Room code", " abc def ", "Join");
  await page.socket();
  expect(page.bodies).toEqual([{ code: "ABC DEF" }]);
});

test("what is typed stays when the speaker's answer arrives", async () => {
  const late = held();
  const page = tab("/", { "GET /api/speakers": late.answer });
  const input = page.field("Room code");
  if (input == null) throw new Error("No field");
  input.value = "ABC";
  late.give(ready);
  await until(() => status(page) === "IT: Ready");
  expect(page.field("Room code")).toBe(input);
  expect(input.value).toBe("ABC");
});

test("pairing a player offers Start room", async () => {
  const page = tab("/", { "GET /api/speakers": unpaired, "POST /api/pair": paired });
  await until(() => page.field("Pairing code") != null);
  expect(page.button("Start")).toBeUndefined();
  page.cloud.routes["GET /api/speakers"] = ready;
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => page.button("Start") !== undefined);
  expect(notice(page)).toBe("Player paired.");
  expect(page.bodies).toEqual([{ code: "ABCD2345" }]);
});

const installLine = () => `curl -fsSL ${window.location.origin}/install.sh | bash`;
const lineBox = (page: Tab) => page.root.querySelector<HTMLElement>(".mine .command");
const heard = (page: Tab) => page.root.querySelector('.install [role="status"]')?.textContent;

async function steps(browser: Parameters<typeof tab>[2] = {}) {
  const page = tab("/", { "GET /api/speakers": unpaired }, browser);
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

test("adding a speaker shows the install line too", async () => {
  const page = tab("/", { "GET /api/speakers": ready });
  await page.click("Add a speaker");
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
    "GET /api/speakers": unpaired,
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

test("a refused code is a refusal, whatever else has appeared meanwhile", async () => {
  const page = tab("/", {
    "GET /api/speakers": ready,
    "POST /api/pair": [409, { refused: "wrong-code" }],
  });
  await page.click("Add a speaker");
  // Paired from another device since Home last asked.
  page.cloud.routes["GET /api/speakers"] = lists(it, living);
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => page.field("Pairing code")?.getAttribute("aria-invalid") === "true");
  expect(page.root.querySelector("dialog[open]")).toBeNull();
  expect(notice(page)).toBeUndefined();
  await page.click("Cancel");
  await until(() => page.root.querySelectorAll(".card").length === 2);
});

test("a lost answer to pairing names nobody when two speakers are new", async () => {
  const page = tab("/", { "GET /api/speakers": ready, "POST /api/pair": [503] });
  await page.click("Add a speaker");
  page.cloud.routes["GET /api/speakers"] = lists(it, living, speaker("p3", null));
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => page.field("Pairing code")?.getAttribute("aria-invalid") === "true");
  expect(page.root.querySelector("dialog[open]")).toBeNull();
});

test("signing out in one tab closes the other", async () => {
  const room = tab("/r/ABCDEF", { "POST /api/join": [200, { room: "room-1" }] });
  const socket = await room.socket();
  socket.accept();
  await until(() => room.button("Search") !== undefined);
  const home = tab("/", { "GET /api/speakers": unpaired, "POST /auth/sign-out": [204] });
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
  const page = tab("/", { "GET /api/speakers": [503] });
  await until(() => page.button("Try again") !== undefined);
  expect(page.root.querySelector(".mine")?.textContent).toContain("Something went wrong.");
  page.cloud.routes["GET /api/speakers"] = ready;
  await page.click("Try again");
  await until(() => status(page) === "IT: Ready");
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
  const page = tab("/", { "GET /api/speakers": ready, "POST /api/rooms": [200, { room: "r" }] });
  page.cloud.pixels = new Uint8ClampedArray(
    Array.from({ length: 48 * 27 }, () => [200, 30, 30, 255]).flat(),
  );
  await page.click("Start");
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

const dialog = (page: Tab) => page.root.querySelector<HTMLDialogElement>("dialog[open]");
const title = (page: Tab) => dialog(page)?.querySelector("h2")?.textContent;
const words = (page: Tab) => dialog(page)?.querySelector("p")?.textContent;
const failure = (page: Tab) => dialog(page)?.querySelector('[role="alert"]')?.textContent;
const onHeading = (page: Tab) => document.activeElement === page.root.querySelector(".mine h2");
const cards = (page: Tab) => [...page.root.querySelectorAll<HTMLElement>(".card")];
const names = (page: Tab) => cards(page).map((each) => each.querySelector("b")?.textContent);
const nameField = (page: Tab) => page.field("Where does it stand?");
const named = (page: Tab, label: string) =>
  page.root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const press = async (page: Tab, label: string) => {
  await until(() => named(page, label)?.disabled === false);
  named(page, label)?.click();
};
/** Opens the three dots of a card and chooses from its menu. */
const choose = async (page: Tab, called: string, item: "Rename" | "Unpair") => {
  await press(page, `More for ${called}`);
  await until(() => page.button(item) !== undefined);
  page.button(item)?.click();
  await until(() => dialog(page) !== null);
};

test("each speaker has a card with its name and what it is doing", async () => {
  const third = speaker("p3", "Attic", { isWaiting: false });
  const page = tab("/", { "GET /api/speakers": lists(itOpen, living, third) });
  await until(() => cards(page).length === 3);
  expect(heading(page)).toBe("Your speakers");
  expect(names(page)).toEqual(["IT", "Living room", "Attic"]);
  expect(status(page)).toBe("IT: Room open, Living room: Ready, Attic: Looking for it…");
  page.clock.advance(3000);
  await until(() => states(page)[2] === "Attic: Not connected");
  // The second try is one request, for all of them.
  expect(asked(page)).toBe(2);
  expect(named(page, "Open IT")?.className).toBe("btn main go");
  expect(named(page, "Start Living room")?.className).toBe("btn go quiet");
  expect(named(page, "Start Living room")?.disabled).toBe(false);
  expect(named(page, "Start Attic")?.disabled).toBe(true);
});

test("starting a speaker opens its room", async () => {
  const page = tab("/", {
    "GET /api/speakers": lists(it, living),
    "POST /api/rooms": [200, { room: "room-9" }],
  });
  await press(page, "Start Living room");
  expect((await page.socket()).room).toBe("room-9");
  expect(page.bodies).toEqual([{ pairing: "p2", wakes: null, sleeps: null }]);
});

test("starting the other speaker asks first and names the room that goes to sleep", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "room-1"]]));
  const late = held();
  const page = tab("/", {
    "GET /api/speakers": lists(itOpen, living),
    "POST /api/rooms": late.answer,
  });
  await press(page, "Start Living room");
  await until(() => dialog(page) !== null);
  expect(title(page)).toBe("Start Living room?");
  expect(words(page)).toBe("The room at IT goes to sleep. Its songs are kept.");
  expect(sent(page, "POST /api/rooms")).toBe(0);
  await page.click("Cancel", "dialog");
  await until(() => dialog(page) === null);
  expect(document.activeElement).toBe(named(page, "Start Living room"));
  await press(page, "Start Living room");
  await page.click("Start Living room", "dialog");
  const buttons = () => [...(dialog(page)?.querySelectorAll("button") ?? [])];
  await until(() => buttons().every((each) => each.getAttribute("aria-disabled") === "true"));
  for (const button of buttons()) button.click();
  await settled();
  expect(sent(page, "POST /api/rooms")).toBe(1);
  late.give([200, { room: "room-2" }]);
  expect((await page.socket()).room).toBe("room-2");
  expect(page.bodies).toEqual([
    {
      pairing: "p2",
      wakes: null,
      sleeps: { id: "room-1", turn: 1 },
    },
  ]);
  // It only sleeps, so the browser still knows the way back.
  expect(localStorage.getItem("rooms")).toContain("room-1");
});

const asleep = { ...ownRoom, turn: 2 };
const itAsleep = { ...it, sleeping: asleep };
const moon = (page: Tab) => page.root.querySelector(".card .state svg");

test("a sleeping room has Wake in place of Start, and opens when it is awake", async () => {
  const page = tab("/", {
    "GET /api/speakers": lists(itAsleep),
    "POST /api/rooms": [200, { room: "room-1" }],
  });
  await until(() => status(page) === "IT: Sleeping");
  expect(moon(page)?.getAttribute("aria-hidden")).toBe("true");
  expect(named(page, "Start IT")).toBeNull();
  expect(named(page, "Wake IT")?.textContent).toBe("Wake");
  await press(page, "Wake IT");
  expect((await page.socket()).room).toBe("room-1");
  expect(page.bodies).toEqual([{ pairing: "p1", wakes: { id: "room-1", turn: 2 }, sleeps: null }]);
});

test("a sleeping room whose speaker is away says both, and Wake is off", async () => {
  const page = tab("/", { "GET /api/speakers": lists({ ...itAsleep, isWaiting: false }) });
  await until(() => status(page) === "IT: Sleeping");
  expect(named(page, "Wake IT")?.disabled).toBe(true);
  page.clock.advance(3000);
  await until(() => status(page) === "IT: Sleeping, not connected");
  expect(named(page, "Wake IT")?.disabled).toBe(true);
  expect(moon(page)).not.toBeNull();
  expect(page.button("Check again")).toBeDefined();
});

test("waking asks first when the other speaker plays, and names the room that goes to sleep", async () => {
  const living2 = { ...living, sleeping: { ...ownRoom, id: "room-2", turn: 2 } };
  const page = tab("/", {
    "GET /api/speakers": lists(itOpen, living2),
    "POST /api/rooms": [200, { room: "room-2" }],
  });
  await press(page, "Wake Living room");
  await until(() => dialog(page) !== null);
  expect(title(page)).toBe("Wake Living room?");
  expect(words(page)).toBe("The room at IT goes to sleep. Its songs are kept.");
  // The cards change while the question stands open. It does not change with them.
  page.cloud.routes["GET /api/speakers"] = lists(itOpen, living);
  comeBack();
  await until(() => named(page, "Start Living room") !== null);
  expect(title(page)).toBe("Wake Living room?");
  await page.click("Cancel", "dialog");
  await until(() => dialog(page) === null);
  expect(document.activeElement).toBe(named(page, "Start Living room"));
  page.cloud.routes["GET /api/speakers"] = lists(itOpen, living2);
  comeBack();
  await until(() => named(page, "Wake Living room") !== null);
  await press(page, "Wake Living room");
  await page.click("Wake Living room", "dialog");
  await page.socket();
  expect(page.bodies).toEqual([
    { pairing: "p2", wakes: { id: "room-2", turn: 2 }, sleeps: { id: "room-1", turn: 1 } },
  ]);
});

test("View room opens the page of a sleeping room, also while its speaker is not connected", async () => {
  const page = tab("/", { "GET /api/speakers": lists({ ...itAsleep, isWaiting: false }) });
  await press(page, "More for IT");
  await until(() => page.button("View room") !== undefined);
  const items = [...page.root.querySelectorAll(".menu button")].map((each) => each.textContent);
  expect(items).toEqual(["View room", "Rename", "Unpair"]);
  page.button("View room")?.click();
  expect((await page.socket()).room).toBe("room-1");
  expect(sent(page, "POST /api/rooms")).toBe(0);
});

test.each([
  ["open", itOpen],
  ["ready", it],
])("View room is not offered for a speaker that is %s", async (_, shown) => {
  const page = tab("/", { "GET /api/speakers": lists(shown) });
  await press(page, "More for IT");
  await until(() => page.button("Rename") !== undefined);
  expect(page.button("View room")).toBeUndefined();
});

test("a room that woke and slept again since is not woken by the old card", async () => {
  const page = tab("/", {
    "GET /api/speakers": lists(itAsleep),
    "POST /api/rooms": [409, { refused: "stale-confirmation" }],
  });
  await until(() => status(page) === "IT: Sleeping");
  page.cloud.routes["GET /api/speakers"] = lists({ ...it, sleeping: { ...ownRoom, turn: 4 } });
  await press(page, "Wake IT");
  await until(() => note(page) === "Something has changed. Check it, then try again.");
  expect(page.sockets).toHaveLength(0);
  await press(page, "Wake IT");
  await until(() => page.bodies.length === 2);
  expect(page.bodies).toMatchObject([{ wakes: { turn: 2 } }, { wakes: { turn: 4 } }]);
});

test("a room that fell asleep is still remembered, one that is gone is not", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "room-1"]]));
  const page = tab("/", { "GET /api/speakers": lists(itOpen) });
  await until(() => cards(page).length === 1);
  page.cloud.routes["GET /api/speakers"] = lists(itAsleep);
  comeBack();
  await until(() => status(page) === "IT: Sleeping");
  expect(localStorage.getItem("rooms")).toContain("room-1");
  // It has its own card, so it is not offered a second time.
  expect(page.text()).not.toContain("Back to your last room");
  page.cloud.routes["GET /api/speakers"] = ready;
  comeBack();
  await until(() => !localStorage.getItem("rooms")?.includes("room-1"));
});

test("the card's button keeps the focus while its word changes", async () => {
  const page = tab("/", { "GET /api/speakers": lists(itOpen) });
  await until(() => named(page, "Open IT") !== null);
  const button = named(page, "Open IT");
  button?.focus();
  for (const [shown, label] of [
    [itAsleep, "Wake IT"],
    [it, "Start IT"],
    [itOpen, "Open IT"],
  ] as const) {
    page.cloud.routes["GET /api/speakers"] = lists(shown);
    comeBack();
    await until(() => named(page, label) !== null);
    expect(named(page, label)).toBe(button);
    expect(document.activeElement).toBe(button);
  }
});

test("a room opened in another tab is asked about before it ends", async () => {
  const page = tab("/", {
    "GET /api/speakers": lists(it, living),
    "POST /api/rooms": [409, { refused: "other-room-open" }],
  });
  await until(() => cards(page).length === 2);
  page.cloud.routes["GET /api/speakers"] = lists(itOpen, living);
  await press(page, "Start Living room");
  await until(() => dialog(page) !== null);
  expect(title(page)).toBe("Start Living room?");
  expect(words(page)).toBe("The room at IT goes to sleep. Its songs are kept.");
  expect(note(page)).toBeUndefined();
  page.cloud.routes["POST /api/rooms"] = [200, { room: "room-2" }];
  await page.click("Start Living room", "dialog");
  await page.socket();
  expect(page.bodies.at(-1)).toEqual({
    pairing: "p2",
    wakes: null,
    sleeps: { id: "room-1", turn: 1 },
  });
});

test.each([
  ["lost", [503] as const],
  ["refused", [409, { refused: "start-failed" }] as const],
])("a %s answer to starting is looked up", async (_, answer) => {
  const page = tab("/", { "GET /api/speakers": ready, "POST /api/rooms": answer });
  await until(() => status(page) === "IT: Ready");
  page.cloud.routes["GET /api/speakers"] = lists(itOpen);
  await press(page, "Start IT");
  expect((await page.socket()).room).toBe("room-1");
});

test.each([
  [
    "start-failed-after-sleep",
    "The room at IT is asleep, but Living room could not start. Try again.",
  ],
  ["try-again", "Something went wrong. Try again."],
  ["player-offline", "The speaker is offline."],
])("a switch that put one room to sleep and started none says both: %s", async (refused, then) => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "room-1"]]));
  const page = tab("/", {
    "GET /api/speakers": lists(itOpen, living),
    "POST /api/rooms": [409, { refused }],
  });
  await press(page, "Start Living room");
  page.cloud.routes["GET /api/speakers"] = lists(itAsleep, living);
  await page.click("Start Living room", "dialog");
  await until(() => note(page) === then);
  expect(dialog(page)).toBeNull();
  expect(status(page)).toBe("IT: Sleeping, Living room: Ready");
  expect(localStorage.getItem("rooms")).toContain("room-1");
});

test("pairing asks for a name, and Not now leaves it out", async () => {
  const page = tab("/", { "GET /api/speakers": unpaired, "POST /api/pair": paired });
  await until(() => page.field("Pairing code") != null);
  page.cloud.routes["GET /api/speakers"] = lists(speaker("p1", null));
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => dialog(page) !== null);
  expect(title(page)).toBe("Name this speaker");
  expect(words(page)).toBe("Everyone in its room sees the name.");
  expect(nameField(page)?.value).toBe("");
  expect(nameField(page)?.hasAttribute("maxlength")).toBe(false);
  await page.click("Not now", "dialog");
  await until(() => dialog(page) === null);
  expect(names(page)).toEqual(["Speaker"]);
  expect(sent(page, "POST /api/name-speaker")).toBe(0);
  expect(document.activeElement).toBe(named(page, "More for Speaker"));
});

test("a lost answer to pairing still asks for the new speaker's name", async () => {
  const page = tab("/", { "GET /api/speakers": ready, "POST /api/pair": [503] });
  await page.click("Add a speaker");
  page.cloud.routes["GET /api/speakers"] = lists(it, speaker("p2", null));
  page.cloud.routes["POST /api/name-speaker"] = [200, {}];
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => dialog(page) !== null);
  const input = nameField(page);
  if (input == null) throw new Error("No field");
  input.value = "Living room";
  await page.click("Save", "dialog");
  await until(() => sent(page, "POST /api/name-speaker") === 1);
  expect(page.bodies.at(-1)).toEqual({ pairing: "p2", name: "Living room" });
});

test("two speakers without a name can be told apart, in the questions too", async () => {
  const first = speaker("p1", null, { isWaiting: false, room: ownRoom });
  const page = tab("/", { "GET /api/speakers": lists(first, living, speaker("p3", null)) });
  await until(() => cards(page).length === 3);
  expect(names(page)).toEqual(["Speaker 1", "Living room", "Speaker 2"]);
  expect(states(page)[0]).toBe("Speaker 1: Room ABCDEF");
  await press(page, "Start Speaker 2");
  await until(() => dialog(page) !== null);
  expect(title(page)).toBe("Start Speaker 2?");
  expect(words(page)).toBe("The room at Speaker 1 goes to sleep. Its songs are kept.");
  await page.click("Cancel", "dialog");
  await choose(page, "Speaker 2", "Unpair");
  expect(title(page)).toBe("Unpair Speaker 2?");
});

test("renaming shows the new name on the card", async () => {
  const page = tab("/", {
    "GET /api/speakers": lists(it, living),
    "POST /api/name-speaker": [200, {}],
  });
  await choose(page, "IT", "Rename");
  const input = nameField(page);
  if (input == null) throw new Error("No field");
  expect(input.value).toBe("IT");
  input.blur();
  input.focus();
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 2]);
  input.value = "Kitchen";
  page.cloud.routes["GET /api/speakers"] = lists({ ...it, name: "Kitchen" }, living);
  // Enter sends the form.
  input.form?.requestSubmit();
  await until(() => dialog(page) === null);
  expect(names(page)).toEqual(["Kitchen", "Living room"]);
  expect(page.bodies).toEqual([{ pairing: "p1", name: "Kitchen" }]);
  expect(document.activeElement).toBe(named(page, "More for Kitchen"));
});

test.each([
  ["refused", [409, { refused: "name-too-long" }] as const, "Use a shorter name."],
  ["unanswered", [503] as const, "Something went wrong. Try again."],
])("a name that is %s stays in the field, also when the card shows it", async (_, answer, why) => {
  const page = tab("/", { "GET /api/speakers": ready, "POST /api/name-speaker": answer });
  await choose(page, "IT", "Rename");
  const input = nameField(page);
  if (input == null) throw new Error("No field");
  input.value = "Kitchen";
  page.cloud.routes["GET /api/speakers"] = lists({ ...it, name: "Kitchen" });
  await page.click("Save", "dialog");
  await until(() => failure(page) === why);
  expect(names(page)).toEqual(["Kitchen"]);
  expect(nameField(page)).toBe(input);
  expect(input.value).toBe("Kitchen");
  expect(described(input)).toEqual(["true", why]);
  page.cloud.routes["POST /api/name-speaker"] = [200, {}];
  await page.click("Save", "dialog");
  await until(() => dialog(page) === null);
  expect(sent(page, "POST /api/name-speaker")).toBe(2);
});

test("unpairing one speaker leaves the others", async () => {
  localStorage.setItem("rooms", JSON.stringify([["GHJKMN", "room-2"]]));
  const page = tab("/", {
    "GET /api/speakers": lists(it, livingOpen),
    "POST /api/unpair-player": [200, {}],
  });
  await choose(page, "IT", "Unpair");
  expect(title(page)).toBe("Unpair IT?");
  expect(words(page)).toBe("The speaker forgets its name and goes back to showing a pairing code.");
  page.cloud.routes["GET /api/speakers"] = lists(livingOpen);
  await page.click("Unpair", "dialog");
  await until(() => cards(page).length === 1);
  expect(dialog(page)).toBeNull();
  expect(notice(page)).toBe("Speaker unpaired.");
  expect(page.bodies).toEqual([{ pairing: "p1", room: null }]);
  expect(status(page)).toBe("Living room: Room open");
  expect(localStorage.getItem("rooms")).toContain("room-2");
  await until(() => onHeading(page));
});

test("unpairing the only speaker shows the pairing steps", async () => {
  localStorage.setItem("rooms", JSON.stringify([["ABCDEF", "room-1"]]));
  const page = tab("/", {
    "GET /api/speakers": lists(itOpen),
    "POST /api/unpair-player": [200, {}],
  });
  await choose(page, "IT", "Unpair");
  page.cloud.routes["GET /api/speakers"] = unpaired;
  await page.click("Unpair", "dialog");
  await until(() => heading(page) === "Connect your speaker");
  expect(page.bodies).toEqual([{ pairing: "p1", room: { id: "room-1", turn: 1 } }]);
  expect(localStorage.getItem("rooms")).not.toContain("room-1");
  await until(() => onHeading(page));
});

test("a lost answer to unpairing counts as done only if that speaker is gone", async () => {
  const page = tab("/", {
    "GET /api/speakers": lists(it, living),
    "POST /api/unpair-player": [503],
  });
  await choose(page, "IT", "Unpair");
  // Another one going says nothing about this one.
  page.cloud.routes["GET /api/speakers"] = lists(it);
  await page.click("Unpair", "dialog");
  await until(() => failure(page) === "Something went wrong. Try again.");
  page.cloud.routes["GET /api/speakers"] = lists(living);
  await until(() => dialog(page)?.querySelector("[aria-disabled]") === null);
  await page.click("Unpair", "dialog");
  await until(() => dialog(page) === null);
  expect(notice(page)).toBe("Speaker unpaired.");
});

test("a change made meanwhile is shown, and nothing is unpaired", async () => {
  const page = tab("/", {
    "GET /api/speakers": ready,
    "POST /api/unpair-player": [409, { refused: "stale-confirmation" }],
  });
  await choose(page, "IT", "Unpair");
  page.cloud.routes["GET /api/speakers"] = lists(itOpen);
  await page.click("Unpair", "dialog");
  await until(() => note(page) === "Something has changed. Check it, then try again.");
  expect(dialog(page)).toBeNull();
  expect(status(page)).toBe("IT: Room open");
});

test("Escape is held back while unpairing, and a dialog closed anyway still says why", async () => {
  const late = held();
  const page = tab("/", { "GET /api/speakers": ready, "POST /api/unpair-player": late.answer });
  await choose(page, "IT", "Unpair");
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
  late.give([503]);
  await until(() => note(page) === "Something went wrong. Try again.");
});

test("adding a speaker can be cancelled and ends nothing", async () => {
  const page = tab("/", { "GET /api/speakers": lists(itOpen) });
  await page.click("Add a speaker");
  await until(() => heading(page) === "Add a speaker");
  expect(page.text()).toContain("beside that speaker.");
  await until(() => onHeading(page));
  await page.click("Cancel");
  await until(() => heading(page) === "Your speaker");
  expect(status(page)).toBe("IT: Room open");
  expect(page.requests.filter((each) => each.startsWith("POST"))).toEqual([]);
});

test("a refused code for one more speaker keeps the cards as they were", async () => {
  const page = tab("/", {
    "GET /api/speakers": ready,
    "POST /api/pair": [409, { refused: "too-many-players" }],
  });
  await page.click("Add a speaker");
  await page.submit("Pairing code", "ABCD2345", "Pair");
  await until(() => page.field("Pairing code")?.getAttribute("aria-invalid") === "true");
  expect(described(page.field("Pairing code"))[1]).toBe("You have 10 speakers. Unpair one first.");
  expect(heading(page)).toBe("Add a speaker");
});

test("coming back to the tab keeps the typed name and the open menu", async () => {
  const page = tab("/", { "GET /api/speakers": lists(it, living) });
  await press(page, "More for IT");
  await until(() => page.button("Rename") !== undefined);
  page.cloud.routes["GET /api/speakers"] = lists(it, { ...living, isWaiting: false });
  comeBack();
  await until(() => states(page)[1] === "Living room: Not connected");
  expect(named(page, "More for IT")?.getAttribute("aria-expanded")).toBe("true");
  page.button("Rename")?.click();
  await until(() => dialog(page) !== null);
  const input = nameField(page);
  if (input == null) throw new Error("No field");
  input.value = "Kit";
  page.cloud.routes["GET /api/speakers"] = lists({ ...it, name: "Office" }, living);
  comeBack();
  await until(() => names(page)[0] === "Office");
  expect(nameField(page)).toBe(input);
  expect(input.value).toBe("Kit");
});

test("a saved name is shown although the list cannot be read", async () => {
  const page = tab("/", { "GET /api/speakers": ready, "POST /api/name-speaker": [200, {}] });
  await choose(page, "IT", "Rename");
  const input = nameField(page);
  if (input == null) throw new Error("No field");
  input.value = "  Big   kitchen ";
  page.cloud.routes["GET /api/speakers"] = [503];
  await page.click("Save", "dialog");
  await until(() => dialog(page) === null);
  expect(names(page)).toEqual(["Big kitchen"]);
});

test("a failed check while a room is open ends the looking, and can be tried again", async () => {
  const attic = speaker("p2", "Attic", { isWaiting: false });
  const page = tab("/", { "GET /api/speakers": lists(itOpen, attic) });
  await until(() => states(page)[1] === "Attic: Looking for it…");
  page.cloud.routes["GET /api/speakers"] = [503];
  page.clock.advance(3000);
  await until(() => states(page)[1] === "Attic: Not connected");
  expect(named(page, "Open IT")?.disabled).toBe(false);
  expect(note(page)).toBeUndefined();
  page.cloud.routes["GET /api/speakers"] = lists(itOpen, { ...attic, isWaiting: true });
  await page.click("Check again");
  await until(() => states(page)[1] === "Attic: Ready");
});

test("another room than the one asked about is never ended unasked", async () => {
  const page = tab("/", {
    "GET /api/speakers": lists(itOpen, living),
    "POST /api/rooms": [409, { refused: "other-room-open" }],
  });
  await press(page, "Start Living room");
  await until(() => dialog(page) !== null);
  const next = { ...itOpen, room: { id: "room-7", code: "PQRSTV" } };
  page.cloud.routes["GET /api/speakers"] = lists(next, living);
  await page.click("Start Living room", "dialog");
  await until(() => note(page) === "The open room changed. Try again.");
  expect(dialog(page)).toBeNull();
  expect(sent(page, "POST /api/rooms")).toBe(1);
  page.cloud.routes["POST /api/rooms"] = [200, { room: "room-2" }];
  await press(page, "Start Living room");
  await page.click("Start Living room", "dialog");
  await page.socket();
  expect(page.bodies.at(-1)).toEqual({
    pairing: "p2",
    wakes: null,
    sleeps: { id: "room-7", turn: 1 },
  });
});

test.each([
  ["open", itOpen, { id: "room-1", turn: 1 }],
  ["sleeping", itAsleep, { id: "room-1", turn: 2 }],
])("unpairing sends the room that was shown, open or sleeping: %s", async (_, shown, room) => {
  const page = tab("/", {
    "GET /api/speakers": lists(shown),
    "POST /api/unpair-player": [200, {}],
  });
  await choose(page, "IT", "Unpair");
  expect(words(page)).toBe(
    "Its room, with its songs and its link, is gone for good. The speaker forgets its name and goes back to showing a pairing code.",
  );
  page.cloud.routes["GET /api/speakers"] = unpaired;
  await page.click("Unpair", "dialog");
  await until(() => page.bodies.length === 1);
  expect(page.bodies).toEqual([{ pairing: "p1", room }]);
});
