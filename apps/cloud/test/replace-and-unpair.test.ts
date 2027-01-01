import { reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { MAX_WRONG_PAIRING_CODES } from "@lmq/core/domain/limits.ts";
import { CLOSED } from "@lmq/protocol/connection.ts";
import type { ToPage } from "@lmq/protocol/to-page.ts";
import { afterEach, expect, test } from "vitest";
import { keyedHash } from "../src/session.ts";
import worker from "../src/worker.ts";
import { pairingOf, profile, savedRegistry, savedRoom } from "./objects.ts";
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
  refusal,
  secret,
  speaker,
  start,
  typed,
} from "./sockets.ts";

const owner = profile("test-owner");
const guest = profile("test-guest");

afterEach(async () => {
  await closeSockets();
  await reset();
});

test("replacing ends the open room, pairs the new player and sends the old one back to a code", async () => {
  const live = await openRoom();
  const next = await connect(secret(2));
  const code = await offered(next);
  const seen = await confirmation(owner);

  await answer(await api("/api/replace-player", owner, { code: typed(code), ...seen }), 200, {});

  expect(await next.next()).toEqual({ type: "waiting" });
  await ended(live);
  await offered(await connect(secret(1)));
  expect(await speaker(owner)).toEqual({
    isPaired: true,
    isWaiting: true,
    room: null,
    pairing: await pairingOf(owner),
  });
  expect(await pairingOf(owner)).not.toBe(seen.pairing);
});

test("unpairing ends the open room and sends the player back to a code", async () => {
  const live = await openRoom();
  const seen = await confirmation(owner);

  await answer(await api("/api/unpair-player", owner, seen), 200, {});

  await ended(live);
  await offered(await connect(secret(1)));
  expect(await speaker(owner)).toEqual({
    isPaired: false,
    isWaiting: false,
    room: null,
    pairing: null,
  });
});

test("a player that only waits is replaced and unpaired too", async () => {
  const { player: old } = await pairSpeaker(owner, secret(1));
  const next = await connect(secret(2));
  const code = await offered(next);
  const seen = await confirmation(owner);
  expect(seen.room).toBeNull();

  await answer(await api("/api/replace-player", owner, { code: typed(code), ...seen }), 200, {});
  expect(await next.next()).toEqual({ type: "waiting" });
  expect(await old.next()).toEqual({ type: "reconnect" });
  await offered(await connect(secret(1)));
  expect(await pairingOf(owner)).not.toBe(seen.pairing);

  const waiting = await confirmation(owner);
  await answer(await api("/api/unpair-player", owner, waiting), 200, {});
  expect(await next.next()).toEqual({ type: "reconnect" });
  await offered(await connect(secret(2)));
  expect(await speaker(owner)).toEqual({
    isPaired: false,
    isWaiting: false,
    room: null,
    pairing: null,
  });
});

test("a player that was away learns it when it returns", async () => {
  const { player } = await pairSpeaker(owner, secret(1));
  await player.close();
  const next = await connect(secret(2));
  const code = await offered(next);
  const seen = await confirmation(owner);

  await answer(await api("/api/replace-player", owner, { code: typed(code), ...seen }), 200, {});
  expect(await next.next()).toEqual({ type: "waiting" });
  await offered(await connect(secret(1)));

  await next.close();
  const again = await confirmation(owner);
  await answer(await api("/api/unpair-player", owner, again), 200, {});
  await offered(await connect(secret(2)));
  expect(await speaker(owner)).toEqual({
    isPaired: false,
    isWaiting: false,
    room: null,
    pairing: null,
  });
});

test("a wrong code ends nothing and is counted", async () => {
  const live = await openRoom();
  const seen = await confirmation(owner);
  const before = await savedRoom(live.id);

  await refusal(await api("/api/replace-player", owner, { code: "?", ...seen }), 409, "wrong-code");
  expect((await savedRegistry()).record.registry.wrongPairingCodes.failures).toEqual([]);

  for (let i = 0; i < MAX_WRONG_PAIRING_CODES; i++) {
    await refusal(
      await api("/api/replace-player", owner, { code: "23456789", ...seen }),
      409,
      "wrong-code",
    );
  }
  await refusal(
    await api("/api/replace-player", owner, { code: "23456789", ...seen }),
    429,
    "too-many-attempts",
  );

  expect(await savedRoom(live.id)).toEqual(before);
  expect(await speaker(owner)).toMatchObject({ room: { id: live.id }, pairing: seen.pairing });
  const key = await keyedHash("attempt", owner.id, env.SESSION_KEY);
  expect(
    (await savedRegistry()).record.registry.wrongPairingCodes.failures.some(
      ([stored]) => stored === key,
    ),
  ).toBe(true);
});

test("a room started after the question is not ended", async () => {
  const { player } = await pairSpeaker(owner);
  const next = await connect(secret(2));
  const code = await offered(next);
  const asked = await confirmation(owner);
  expect(asked.room).toBeNull();
  const id = await start(owner);
  expect(await player.next()).toEqual({ type: "reconnect" });

  await refusal(
    await api("/api/replace-player", owner, { code: typed(code), ...asked }),
    409,
    "stale-confirmation",
  );
  await refusal(await api("/api/unpair-player", owner, asked), 409, "stale-confirmation");

  expect(await speaker(owner)).toMatchObject({
    isPaired: true,
    room: { id },
    pairing: asked.pairing,
  });
  expect((await savedRoom(id)).record?.isClosing).toBe(false);
  expect(next.queued()).toEqual([]);
});

test("one person cannot change another person's pairing", async () => {
  const live = await openRoom();
  const next = await connect(secret(2));
  const code = await offered(next);
  const seen = await confirmation(owner);
  const spoof = { by: owner.id, attemptKey: "client-key" };

  await refusal(
    await api("/api/replace-player", guest, { code: typed(code), ...seen, ...spoof }),
    409,
    "stale-confirmation",
  );
  await refusal(
    await api("/api/unpair-player", guest, { ...seen, ...spoof }),
    409,
    "stale-confirmation",
  );

  expect(await speaker(owner)).toMatchObject({
    isPaired: true,
    room: { id: live.id },
    pairing: seen.pairing,
  });
  expect(await speaker(guest)).toEqual({
    isPaired: false,
    isWaiting: false,
    room: null,
    pairing: null,
  });
  expect((await savedRoom(live.id)).record?.isClosing).toBe(false);
});

test("the same request again changes nothing", async () => {
  const { player } = await pairSpeaker(owner, secret(1));
  const next = await connect(secret(2));
  const code = await offered(next);
  const seen = await confirmation(owner);
  const replace = { code: typed(code), ...seen };

  await answer(await api("/api/replace-player", owner, replace), 200, {});
  expect(await next.next()).toEqual({ type: "waiting" });
  expect(await player.next()).toEqual({ type: "reconnect" });
  const afterReplace = await speaker(owner);

  await refusal(await api("/api/replace-player", owner, replace), 409, "stale-confirmation");
  expect(await speaker(owner)).toEqual(afterReplace);

  const unpaired = await confirmation(owner);
  await answer(await api("/api/unpair-player", owner, unpaired), 200, {});
  const afterUnpair = await speaker(owner);
  await refusal(await api("/api/unpair-player", owner, unpaired), 409, "stale-confirmation");
  expect(await speaker(owner)).toEqual(afterUnpair);
});

test("replace and unpair need our pages, a session and a body of the right shape", async () => {
  await pairSpeaker(owner);
  const seen = await confirmation(owner);
  for (const path of ["/api/replace-player", "/api/unpair-player"] as const) {
    expect((await api(path, owner, seen, { Origin: "null" })).status).toBe(403);
    expect((await api(path, null, seen)).status).toBe(401);
    for (const body of ["{", "null", "{}", '{"pairing":1,"room":null}']) {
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
  }
  expect(
    (
      await worker.fetch(
        new Request(`${env.PUBLIC_URL}/api/replace-player`, {
          method: "POST",
          body: JSON.stringify({ pairing: seen.pairing, room: seen.room }),
          headers: { Cookie: await cookie(owner), Origin: env.PUBLIC_URL },
        }),
        env,
      )
    ).status,
  ).toBe(400);
});

async function confirmation(by: typeof owner) {
  const answer = (await speaker(by)) as { pairing: string | null; room: { id: string } | null };
  if (answer.pairing === null) throw new Error("No pairing");
  return { pairing: answer.pairing, room: answer.room?.id ?? null };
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
