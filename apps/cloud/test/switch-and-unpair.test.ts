import { evictDurableObject, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { CLOSED } from "@lmq/protocol/connection.ts";
import type { ToPage } from "@lmq/protocol/to-page.ts";
import { afterEach, expect, test } from "vitest";
import worker from "../src/worker.ts";
import { profile, registry, room, savedRoom } from "./objects.ts";
import {
  answer,
  api,
  closeSockets,
  connect,
  cookie,
  join,
  type listen,
  offered,
  openPage,
  pairSpeaker,
  pairWith,
  refusal,
  secret,
  speakers,
  start,
} from "./sockets.ts";

const owner = profile("test-owner");
const guest = profile("test-guest");

afterEach(async () => {
  await closeSockets();
  await reset();
});

test("the music moves from one speaker to the other, and both stay paired", async () => {
  const live = await openRoom();
  const { player: waiting, pairing } = await pairSpeaker(owner, secret(2));
  const first = (await speakers(owner))[0]?.pairing;

  const next = await start(owner, pairing, { sleeps: { id: live.id, turn: 1 } });

  expect(await until(live.player, "room-ended")).toEqual({ type: "room-ended" });
  expect(await live.player.closed).toBe(CLOSED.roomEnded);
  expect(await last(live.page)).toMatchObject({ type: "sleeping", view: { role: "owner" } });
  expect(await last(live.guestPage)).toMatchObject({ type: "sleeping", view: { role: "guest" } });
  expect(await waiting.next()).toEqual({ type: "reconnect" });
  const second = await connect(secret(2));
  expect(await second.next()).toEqual({ type: "in-room", room: next });
  const back = await connect(secret(1));
  expect(await back.next()).toEqual({ type: "waiting" });
  const code = (await savedRoom(next)).record?.room.code;
  const asleep = { id: live.id, code: (await savedRoom(live.id)).record?.room.code, turn: 2 };
  const open = { id: next, code, turn: 1 };
  expect(await speakers(owner)).toEqual([
    { pairing: first, name: null, isWaiting: true, room: null, sleeping: asleep },
    { pairing, name: null, isWaiting: false, room: open, sleeping: null },
  ]);

  // And back, without a pairing code.
  const again = await start(owner, first, {
    wakes: { id: live.id, turn: 2 },
    sleeps: { id: next, turn: 1 },
  });
  expect(await back.next()).toEqual({ type: "reconnect" });
  expect(again).toBe(live.id);
});

test("unpairing ends the open room and sends the player back to a code", async () => {
  const live = await openRoom();
  const seen = await confirmation(owner);

  await answer(await api("/api/unpair-player", owner, seen), 200, {});

  await ended(live);
  await offered(await connect(secret(1)));
  expect(await speakers(owner)).toEqual([]);
});

test("a player that only waits, or was away, is unpaired too", async () => {
  const { player } = await pairSpeaker(owner);
  await answer(await api("/api/unpair-player", owner, await confirmation(owner)), 200, {});
  expect(await player.next()).toEqual({ type: "reconnect" });
  const again = await connect(secret(1));
  await pairWith(owner, await offered(again));
  expect(await again.next()).toEqual({ type: "waiting" });

  await again.close();
  await answer(await api("/api/unpair-player", owner, await confirmation(owner)), 200, {});
  await offered(await connect(secret(1)));
  expect(await speakers(owner)).toEqual([]);
});

test("a room started after the question is not ended", async () => {
  const { pairing } = await pairSpeaker(owner);
  const { pairing: other } = await pairSpeaker(owner, secret(2));
  const asked = await confirmation(owner);
  expect(asked).toEqual({ pairing, room: null });
  const id = await start(owner);

  await refusal(await api("/api/unpair-player", owner, asked), 409, "stale-confirmation");
  for (const [sleeps, reason] of [
    [null, "other-room-open"],
    [{ id: "the-room-before", turn: 1 }, "stale-confirmation"],
    [{ id, turn: 3 }, "stale-confirmation"],
  ] as const) {
    const switching = await api("/api/rooms", owner, { pairing: other, wakes: null, sleeps });
    await refusal(switching, 409, reason);
  }

  expect(await speakers(owner)).toMatchObject([
    { pairing, room: { id } },
    { pairing: other, isWaiting: true, room: null },
  ]);
  expect((await savedRoom(id)).record?.isClosing).toBe(false);
});

test("one person cannot start, name or unpair another person's speaker", async () => {
  const live = await openRoom();
  const seen = await confirmation(owner);
  const before = await speakers(owner);
  const spoof = { by: owner.id, attemptKey: "client-key", profile: owner };
  const { pairing } = seen;
  const rooms = await api("/api/rooms", guest, {
    pairing,
    wakes: null,
    sleeps: { id: live.id, turn: 1 },
    ...spoof,
  });
  await refusal(rooms, 409, "no-such-speaker");
  const name = await api("/api/name-speaker", guest, { pairing, name: "Mine", ...spoof });
  await refusal(name, 409, "no-such-speaker");
  const unpair = await api("/api/unpair-player", guest, { ...seen, ...spoof });
  await refusal(unpair, 409, "stale-confirmation");

  expect(await speakers(owner)).toEqual(before);
  expect(await speakers(guest)).toEqual([]);
  expect((await savedRoom(live.id)).record?.isClosing).toBe(false);
});

test("the same unpairing again changes nothing", async () => {
  const { pairing: other } = await pairSpeaker(owner);
  await pairSpeaker(owner, secret(2));
  const seen = { pairing: other, room: null };
  await answer(await api("/api/unpair-player", owner, seen), 200, {});
  const left = await speakers(owner);
  expect(left).toHaveLength(1);
  await refusal(await api("/api/unpair-player", owner, seen), 409, "stale-confirmation");
  expect(await speakers(owner)).toEqual(left);
});

test("a name is kept until it is taken away, and is not too long", async () => {
  const { pairing } = await pairSpeaker(owner);
  const name = async (name: string) => api("/api/name-speaker", owner, { pairing, name });
  await answer(await name("  Living\n room "), 200, {});
  await evictDurableObject(registry());
  expect(await speakers(owner)).toMatchObject([{ name: "Living room" }]);
  await refusal(await name("a".repeat(41)), 409, "name-too-long");
  expect(await speakers(owner)).toMatchObject([{ name: "Living room" }]);
  await answer(await name(" "), 200, {});
  expect(await speakers(owner)).toMatchObject([{ name: null }]);
});

test("a new name reaches the open room's pages, and its next room has it from the start", async () => {
  const live = await openRoom();
  const { pairing } = await confirmation(owner);
  const named = await api("/api/name-speaker", owner, { pairing, name: "IT" });
  await answer(named, 200, {});
  expect(await renamed(live.page)).toMatchObject({ name: "IT", speaker: pairing });
  expect(await renamed(live.guestPage)).toMatchObject({ name: "IT", speaker: null });
  expect((await savedRoom(live.id)).record?.name).toBe("IT");

  await live.player.close();
  await room(live.id).end({ id: live.id, turn: 1 });
  const waiting = await connect(secret(1));
  expect(await waiting.next()).toEqual({ type: "waiting" });
  expect((await savedRoom(await start(owner))).record?.name).toBe("IT");
});

const bodies = {
  "/api/name-speaker": ['{"pairing":"x"}', `{"pairing":"x","name":"${"a".repeat(1_001)}"}`],
  "/api/rooms": [
    "",
    '{"pairing":"x"}',
    '{"pairing":"x","ends":null}',
    '{"pairing":"x","wakes":null,"sleeps":{"id":"y"}}',
  ],
  "/api/unpair-player": ['{"pairing":"x"}', '{"pairing":"x","room":"y"}'],
} as const;
test.each(["/api/name-speaker", "/api/rooms", "/api/unpair-player"] as const)(
  "%s needs our pages, a session and a body of the right shape",
  async (path) => {
    await pairSpeaker(owner);
    const right = { pairing: "x", room: null, wakes: null, sleeps: null, name: "IT" };
    expect((await api(path, owner, right, { Origin: "null" })).status).toBe(403);
    expect((await api(path, null, right)).status).toBe(401);
    const wrong = '{"pairing":1,"room":null,"wakes":null,"sleeps":null,"name":"IT"}';
    for (const body of ["{", "null", "{}", wrong, ...bodies[path]]) {
      const response = await worker.fetch(
        new Request(`${env.PUBLIC_URL}${path}`, {
          method: "POST",
          body,
          headers: { Cookie: await cookie(owner), Origin: env.PUBLIC_URL },
        }),
        env,
      );
      expect(response.status).toBe(400);
    }
  },
);

async function confirmation(by: typeof owner) {
  const [first] = await speakers(by);
  if (first === undefined) throw new Error("No speaker");
  const { pairing, room: open, sleeping } = first;
  const shown = open ?? sleeping ?? null;
  return { pairing, room: shown === null ? null : { id: shown.id, turn: shown.turn } };
}

async function openRoom() {
  const { player: waiting } = await pairSpeaker(owner, secret(1));
  const id = await start(owner);
  expect(await waiting.next()).toEqual({ type: "reconnect" });
  await waiting.close();
  const player = await connect(secret(1));
  expect(await player.next()).toEqual({ type: "in-room", room: id });
  player.socket.send(JSON.stringify({ type: "hello", held: null }));
  const code = (await savedRoom(id)).record?.room.code ?? "";
  await join(guest, code);
  const page = await openPage(id, owner);
  await welcome(page);
  const guestPage = await openPage(id, guest);
  await welcome(guestPage);
  return { id, player, page, guestPage };
}

async function welcome(page: Awaited<ReturnType<typeof openPage>>) {
  expect((await page.next())?.type).toBe("welcome");
  expect((await page.next())?.type).toBe("room");
}

async function ended(live: Awaited<ReturnType<typeof openRoom>>) {
  expect(await until(live.player, "room-ended")).toEqual({ type: "room-ended" });
  expect(await live.player.closed).toBe(CLOSED.roomEnded);
  expect(await last(live.page)).toEqual({ type: "room-ended" });
  expect(await live.page.closed).toBe(CLOSED.roomEnded);
  expect(await last(live.guestPage)).toEqual({ type: "room-ended" });
  expect(await live.guestPage.closed).toBe(CLOSED.roomEnded);
  expect((await savedRoom(live.id)).record).toBeNull();
}

async function renamed(page: Awaited<ReturnType<typeof openPage>>) {
  for (;;) {
    const message = await page.next();
    if (message?.type === "room" && message.view.name !== null) return message.view;
  }
}

async function last(page: Awaited<ReturnType<typeof listen<typeof ToPage>>>) {
  let message = await page.next();
  while (page.queued().length > 0) message = await page.next();
  return message;
}

async function until(player: Awaited<ReturnType<typeof connect>>, type: string): Promise<unknown> {
  for (;;) {
    const message = await player.next();
    if (message?.type === type) return message;
  }
}
