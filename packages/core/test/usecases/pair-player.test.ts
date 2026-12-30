import { expect, test } from "vitest";
import type { Code } from "../../src/domain/code.ts";
import { attemptKey, type PersonId, playerId, roomId } from "../../src/domain/ids.ts";
import {
  CODE_ATTEMPTS,
  PAIRING_CODE_LENGTH,
  PAIRING_CODE_LIFETIME_MS,
} from "../../src/domain/limits.ts";
import { changeRegistry } from "../../src/usecases/change-registry.ts";
import type { Deps } from "../../src/usecases/messages.ts";
import { offerPairingCode } from "../../src/usecases/offer-pairing-code.ts";
import { pairPlayer } from "../../src/usecases/pair-player.ts";
import { readPairing } from "../../src/usecases/read-pairing.ts";
import { MINUTE } from "../domain/builders.ts";
import { ann, owner, paired, speaker, typed, World } from "./world.ts";

const otherSpeaker = playerId("speaker-2");

function claim(w: World, by: PersonId, code: Code) {
  return pairPlayer(w.deps, { by, code, attemptKey: attemptKey(by) });
}

async function offered(w: World, player = speaker): Promise<Code> {
  const offer = await offerPairingCode(w.deps, player);
  if (!offer.ok) throw new Error(offer.reason);
  return offer.code;
}

/** Every byte of the n-th draw is the n-th value; the last value repeats. 255 makes no code. */
function drawing(w: World, ...values: number[]): { deps: Deps; draws: () => number } {
  let draws = 0;
  const randomBytes = () =>
    new Uint8Array(PAIRING_CODE_LENGTH).fill(values[draws++] ?? values.at(-1) ?? 0);
  return { deps: { ...w.deps, randomBytes }, draws: () => draws };
}

test("blocks a person after five wrong codes, without storing who they are", async () => {
  const w = new World();
  const claim = { by: owner.id, code: typed("ABCDEFGH"), attemptKey: attemptKey("opaque") };
  for (let i = 0; i < 5; i++)
    expect(await pairPlayer(w.deps, claim)).toEqual({ ok: false, reason: "wrong-code" });
  const { registryWrites } = w.count;
  expect(await pairPlayer(w.deps, claim)).toEqual({ ok: false, reason: "too-many-attempts" });
  expect(w.count.registryWrites).toBe(registryWrites);
  expect(JSON.stringify(w.registry)).not.toContain(owner.id);
});

test("a code works once and a renewed one replaces it", async () => {
  const w = new World();
  const old = await offerPairingCode(w.deps, speaker);
  const offer = await offerPairingCode(w.deps, speaker);
  if (!old.ok || !offer.ok) throw new Error("no code");
  const claim = (by: PersonId, code: Code) =>
    pairPlayer(w.deps, { by, code, attemptKey: attemptKey(by) });
  expect(await claim(owner.id, old.code)).toEqual({ ok: false, reason: "wrong-code" });
  expect(await claim(owner.id, offer.code)).toEqual({ ok: true });
  expect(await claim(ann.id, offer.code)).toEqual({ ok: false, reason: "wrong-code" });
  expect(await offerPairingCode(w.deps, speaker)).toEqual({ ok: false, reason: "already-paired" });
});

test("retries with new bytes a code another waiting player holds", async () => {
  const w = new World();
  const first = await offerPairingCode(drawing(w, 0).deps, otherSpeaker);
  const second = drawing(w, 0, 1);
  const offer = await offerPairingCode(second.deps, speaker);
  if (!first.ok || !offer.ok) throw new Error("no code");
  expect(offer.code).not.toBe(first.code);
  expect(offer.expiresAt).toBe(w.now + PAIRING_CODE_LIFETIME_MS);
  expect(second.draws()).toBe(2);
});

test("gives up after five codes that are all taken, writing nothing", async () => {
  const w = new World();
  await offerPairingCode(drawing(w, 0).deps, otherSpeaker);
  const { registryWrites } = w.count;
  const taken = drawing(w, 0);
  expect(await offerPairingCode(taken.deps, speaker)).toEqual({ ok: false, reason: "unavailable" });
  expect(taken.draws()).toBe(CODE_ATTEMPTS);
  expect(w.count.registryWrites).toBe(registryWrites);
});

test("bytes that never make a code give unavailable and no write", async () => {
  const w = new World();
  const useless = drawing(w, 255);
  expect(await offerPairingCode(useless.deps, speaker)).toEqual({
    ok: false,
    reason: "unavailable",
  });
  expect(useless.draws()).toBe(CODE_ATTEMPTS);
  expect(w.count.registryWrites).toBe(0);
});

test("refuses a code exactly ten minutes after the offer", async () => {
  const w = new World();
  const code = await offered(w);
  w.now += 10 * MINUTE;
  expect(await claim(w, owner.id, code)).toEqual({ ok: false, reason: "wrong-code" });
  w.now -= 1;
  expect(await claim(w, owner.id, code)).toEqual({ ok: true });
});

test("a failed save rejects and leaves nobody paired", async () => {
  const w = new World();
  const code = await offered(w);
  const before = w.registry;
  w.failNext = "registry.change";
  await expect(claim(w, owner.id, code)).rejects.toThrow();
  expect(w.registry).toEqual(before);
  expect(await readPairing(w.deps, owner.id)).toBeNull();
  expect(await claim(w, owner.id, code)).toEqual({ ok: true });
});

test("an owner with a player is refused and the offered code stays usable", async () => {
  const w = await paired();
  const code = await offered(w, otherSpeaker);
  const { registryWrites } = w.count;
  expect(await claim(w, owner.id, code)).toEqual({ ok: false, reason: "has-player" });
  expect(w.count.registryWrites).toBe(registryWrites);
  expect(await claim(w, ann.id, code)).toEqual({ ok: true });
});

test("each pairing has its own ID, read by its owner only and without a write", async () => {
  const w = await paired();
  const { registryWrites } = w.count;
  const mine = await readPairing(w.deps, owner.id);
  expect(mine).toEqual({ pairing: expect.any(String), room: null });
  expect(await readPairing(w.deps, ann.id)).toBeNull();
  expect(w.count.registryWrites).toBe(registryWrites);
  await claim(w, ann.id, await offered(w, otherSpeaker));
  expect((await readPairing(w.deps, ann.id))?.pairing).not.toBe(mine?.pairing);
});

test("a confirmation names the owner's open room", async () => {
  const w = await paired();
  const room = { id: roomId("room-1"), code: typed("ABC234"), ownerId: owner.id };
  await changeRegistry(w.deps, ({ registry }) => registry.startRoom(room, true));
  expect(await readPairing(w.deps, owner.id)).toMatchObject({ room: room.id });
});

test("wakes the Registry at the earliest room still starting", async () => {
  const w = new World();
  await changeRegistry(w.deps, ({ starting, now }) => {
    starting.set(roomId("room-1"), now + 2 * MINUTE);
    starting.set(roomId("room-2"), now + MINUTE);
  });
  expect(w.registryWakeAt).toBe(w.now + MINUTE);
  await changeRegistry(w.deps, ({ starting }) => starting.clear());
  expect(w.registryWakeAt).toBeNull();
});
