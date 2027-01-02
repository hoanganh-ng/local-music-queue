import { expect, test } from "vitest";
import { pairingId, playerId } from "../../src/domain/ids.ts";
import { parsePlayerName } from "../../src/domain/player-name.ts";
import { namePlayer } from "../../src/usecases/name-player.ts";
import { readSpeakers } from "../../src/usecases/read-speakers.ts";
import { ann, owner, paired } from "./world.ts";

const second = playerId("speaker-2");

function named(text: string) {
  const parsed = parsePlayerName(text);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.name;
}

test("a name stays with its player, and two players may have the same", async () => {
  const w = await paired(await paired(), second);
  for (const player of [undefined, second]) {
    const pairing = w.pairing(owner, player);
    expect(await namePlayer(w.deps, owner.id, pairing, named("IT"))).toEqual({ ok: true });
  }
  expect(await readSpeakers(w.deps, owner.id)).toMatchObject([{ name: "IT" }, { name: "IT" }]);
  await namePlayer(w.deps, owner.id, w.pairing(), null);
  expect(await readSpeakers(w.deps, owner.id)).toMatchObject([{ name: null }, { name: "IT" }]);
});
test("nobody names another person's player", async () => {
  const w = await paired();
  const { registryWrites } = w.count;
  const refused = { ok: false, reason: "no-such-speaker" };
  expect(await namePlayer(w.deps, ann.id, w.pairing(), named("Mine"))).toEqual(refused);
  expect(await namePlayer(w.deps, owner.id, pairingId("unknown"), named("IT"))).toEqual(refused);
  expect(w.count.registryWrites).toBe(registryWrites);
});
