import { expect, test } from "vitest";
import type { Code } from "../../src/domain/code.ts";
import { attemptKey, type PersonId, playerId, roomId } from "../../src/domain/ids.ts";
import {
  CODE_ATTEMPTS,
  MAX_PLAYERS_PER_OWNER,
  PAIRING_CODE_LENGTH,
  PAIRING_CODE_LIFETIME_MS,
} from "../../src/domain/limits.ts";
import { changeRegistry } from "../../src/usecases/change-registry.ts";
import type { Deps } from "../../src/usecases/messages.ts";
import { offerPairingCode } from "../../src/usecases/offer-pairing-code.ts";
import { pairPlayer } from "../../src/usecases/pair-player.ts";
import { readSpeakers } from "../../src/usecases/read-speakers.ts";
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
  expect(await claim(owner.id, offer.code)).toMatchObject({ ok: true });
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
  expect(await claim(w, owner.id, code)).toMatchObject({ ok: true });
});

test("a failed save rejects and leaves nobody paired", async () => {
  const w = new World();
  const code = await offered(w);
  const before = w.registry;
  w.failNext = "registry.change";
  await expect(claim(w, owner.id, code)).rejects.toThrow();
  expect(w.registry).toEqual(before);
  expect(await readSpeakers(w.deps, owner.id)).toEqual([]);
  expect(await claim(w, owner.id, code)).toMatchObject({ ok: true });
});

test("the eleventh player is refused and its code still works", async () => {
  const w = new World();
  for (let i = 1; i <= MAX_PLAYERS_PER_OWNER; i++) await paired(w, playerId(`mine-${i}`));
  const code = await offered(w, otherSpeaker);
  const { registryWrites } = w.count;
  expect(await claim(w, owner.id, code)).toEqual({ ok: false, reason: "too-many-players" });
  expect(w.count.registryWrites).toBe(registryWrites);
  expect(await claim(w, ann.id, code)).toMatchObject({ ok: true });
});

test("each pairing has its own ID, read by its owner only and without a write", async () => {
  const w = await paired();
  const code = await offered(w, otherSpeaker);
  const second = await claim(w, owner.id, code);
  if (!second.ok) throw new Error(second.reason);
  const { registryWrites } = w.count;
  const mine = await readSpeakers(w.deps, owner.id);
  expect(mine.map(({ pairing }) => pairing)).toEqual([w.pairing(), second.pairing]);
  expect(second.pairing).not.toBe(w.pairing());
  expect(await readSpeakers(w.deps, ann.id)).toEqual([]);
  expect(w.count.registryWrites).toBe(registryWrites);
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
