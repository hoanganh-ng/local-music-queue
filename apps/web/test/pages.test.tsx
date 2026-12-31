// @vitest-environment happy-dom
import { render } from "preact";
import { afterEach, expect, test } from "vitest";
import { App, type Environment } from "../src/app.tsx";
import { openSessionChannel } from "../src/signed-out.ts";
import { Clock } from "./clock.ts";
import { roomView, StandInSocket, song, until, video } from "./stand-ins.ts";

type Answer = readonly [status: number, body?: object];
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  localStorage.clear();
});

const me: Answer = [200, { name: "Anh", who: "person-1", expiresAt: 1 }];

/** One open tab, with a stand-in for the cloud. */
function tab(path: string, routes: Record<string, Answer> = {}, isCopyRefused = false) {
  window.history.replaceState(null, "", path);
  const requests: string[] = [];
  const bodies: unknown[] = [];
  const sockets: StandInSocket[] = [];
  const copied: string[] = [];
  const clock = new Clock();
  const channel = openSessionChannel();
  const cloud: { routes: Record<string, Answer>; pixels?: Uint8ClampedArray } = {
    routes: { "GET /api/me": me, ...routes },
  };
  const environment: Environment = {
    fetch: async (address, init) => {
      const request = `${init?.method ?? "GET"} ${address}`;
      requests.push(request);
      if (typeof init?.body === "string") bodies.push(JSON.parse(init.body));
      const [status, body] = cloud.routes[request] ?? [404];
      return new Response(body === undefined ? null : JSON.stringify(body), { status });
    },
    openSocket: (room, deliberate, events) => {
      const socket = new StandInSocket(deliberate, events, room);
      sockets.push(socket);
      return socket;
    },
    copy: async (text) => {
      if (isCopyRefused) throw new Error("Copying refused");
      copied.push(text);
    },
    readPicture: async () => {
      if (cloud.pixels === undefined) throw new Error("No picture");
      return cloud.pixels;
    },
    later: clock.later,
    now: clock.now,
    random: () => 0,
    storage: localStorage,
    channel,
  };
  const root = document.createElement("div");
  document.body.append(root);
  render(<App environment={environment} />, root);
  cleanups.push(() => {
    render(null, root);
    root.remove();
    channel.close();
  });

  const text = () => root.textContent ?? "";
  const button = (name: string) =>
    [...root.querySelectorAll("button")].find((each) => each.textContent === name);
  const field = (label: string) =>
    [...root.querySelectorAll("label")]
      .find((each) => each.textContent?.startsWith(label))
      ?.querySelector("input");
  const click = async (name: string) => {
    await until(() => button(name)?.disabled === false);
    button(name)?.click();
  };
  const submit = async (label: string, value: string, name: string) => {
    await until(() => field(label) != null);
    const input = field(label);
    if (input == null) throw new Error("No field");
    input.value = value;
    await click(name);
  };
  const socket = async (number = 1) => {
    await until(() => sockets.length >= number);
    const found = sockets[number - 1];
    if (found === undefined) throw new Error("No socket");
    return found;
  };
  return {
    root,
    text,
    button,
    field,
    click,
    submit,
    socket,
    sockets,
    requests,
    bodies,
    copied,
    clock,
    cloud,
  };
}

const joined: Record<string, Answer> = { "POST /api/join": [200, { room: "room-1" }] };

test("sign in, open a link, join, paste, add, and see the song waiting", async () => {
  const signedOut = tab("/r/ABCDEF", { "POST /api/join": [401] });
  await until(() => signedOut.button("Sign in with Google") !== undefined);
  const form = signedOut.button("Sign in with Google")?.closest("form");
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
  await until(() => page.text().includes("You are not in this room."));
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
  await until(() => page.text().includes("The room has ended."));
  expect(page.requests.filter((each) => each === "POST /api/join")).toHaveLength(1);
  expect(localStorage.getItem("rooms")).not.toContain("ABCDEF");
});

test("starting a room opens it by ID, then shows its code in the address", async () => {
  const page = tab("/", {
    "GET /api/speaker": [200, { isPaired: true, isWaiting: true, room: null }],
    "POST /api/rooms": [200, { room: "room-9" }],
  });
  await page.click("Start room");
  const socket = await page.socket();
  expect(socket.room).toBe("room-9");
  socket.accept("person-1", roomView({ role: "owner", actions: ["end-room"] }));
  await until(() => window.location.pathname === "/r/ABCDEF");
  expect(localStorage.getItem("rooms")).toContain("room-9");
  expect(page.sockets).toHaveLength(1);
  await page.click("Copy link");
  expect(page.copied).toEqual([`${window.location.origin}/r/ABCDEF`]);
});

test("a link that cannot be copied is shown as text", async () => {
  const page = tab("/r/ABCDEF", joined, true);
  const socket = await page.socket();
  socket.accept();
  const link = `${window.location.origin}/r/ABCDEF`;
  await until(() => page.button("Copy link") !== undefined);
  expect(page.text()).not.toContain(link);
  await page.click("Copy link");
  await until(() => page.text().includes(link));
});

test("a typed code opens its room", async () => {
  const page = tab("/", {
    ...joined,
    "GET /api/speaker": [200, { isPaired: false, isWaiting: false, room: null }],
  });
  await page.submit("Room code", " abc def ", "Join");
  await page.socket();
  expect(page.bodies).toEqual([{ code: "ABC DEF" }]);
});

test("pairing a player offers Start room", async () => {
  const page = tab("/", {
    "GET /api/speaker": [200, { isPaired: false, isWaiting: false, room: null }],
    "POST /api/pair": [200, {}],
  });
  await until(() => page.field("Pairing code") != null);
  expect(page.button("Start room")).toBeUndefined();
  page.cloud.routes["GET /api/speaker"] = [200, { isPaired: true, isWaiting: true, room: null }];
  await page.submit("Pairing code", "ABCD2345", "Pair player");
  await until(() => page.button("Start room") !== undefined);
  expect(page.bodies).toEqual([{ code: "ABCD2345" }]);
});

test("a refusal from the cloud is shown in plain words", async () => {
  const page = tab("/", {
    "GET /api/speaker": [200, { isPaired: true, isWaiting: true, room: null }],
    "POST /api/rooms": [409, { refused: "player-offline" }],
  });
  await page.click("Start room");
  await until(() => page.root.querySelector('[role="status"]')?.textContent !== "");
  expect(page.root.querySelector('[role="status"]')?.textContent).toContain("speaker is offline");
});

test("a wrong room code is answered on the page", async () => {
  const page = tab("/r/ZZZZZZ", { "POST /api/join": [409, { refused: "no-such-room" }] });
  await until(() => page.text().includes("No room has this code."));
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

test("signing out in one tab closes the other", async () => {
  const room = tab("/r/ABCDEF", joined);
  const socket = await room.socket();
  socket.accept();
  await until(() => room.button("Look up") !== undefined);
  const home = tab("/", {
    "GET /api/speaker": [200, { isPaired: false, isWaiting: false, room: null }],
    "POST /auth/sign-out": [204],
  });
  await home.click("Sign out");
  await until(() => socket.isClosed);
  await until(() => room.button("Sign in with Google") !== undefined);
  await until(() => home.button("Sign in with Google") !== undefined);
  expect(home.requests).toContain("POST /auth/sign-out");
  expect(localStorage.getItem("rooms")).toBeNull();
  room.clock.advance(600_000);
  expect(room.sockets).toHaveLength(1);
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
  await until(() => page.button("Sign in with Google") !== undefined);
  expect(page.sockets).toHaveLength(1);
});

test("only a passing failure to join offers to try again", async () => {
  const wrong = tab("/r/ZZZZZZ", { "POST /api/join": [409, { refused: "no-such-room" }] });
  await until(() => wrong.text().includes("No room has this code."));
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
  await until(() => page.text().includes("The room has ended."));
  expect(page.requests).not.toContain("POST /api/join");
});

test("pairing again after a lost answer finds the player paired", async () => {
  const page = tab("/", {
    "GET /api/speaker": [200, { isPaired: false, isWaiting: false, room: null }],
    "POST /api/pair": [409, { refused: "wrong-code" }],
  });
  await page.submit("Pairing code", "ABCD2345", "Pair player");
  await until(() => page.text().includes("That code is not right."));
  page.cloud.routes["GET /api/speaker"] = [200, { isPaired: true, isWaiting: true, room: null }];
  await page.submit("Pairing code", "ABCD2345", "Pair player");
  await until(() => page.button("Start room") !== undefined);
  await until(() => page.text().includes("Player paired."));
  expect(page.text()).not.toContain("That code is not right.");
});

test("an open room has a way to the Home page, where people sign out", async () => {
  const page = tab("/r/ABCDEF", joined);
  (await page.socket()).accept();
  await until(() => page.button("Copy link") !== undefined);
  expect(page.root.querySelector('a[href="/"]')?.textContent).toBe("Home");
});
