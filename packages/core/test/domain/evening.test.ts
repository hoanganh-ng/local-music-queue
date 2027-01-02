import { expect, test } from "vitest";
import { parseCode } from "../../src/domain/code.ts";
import { entryId, personId, playId, roomId } from "../../src/domain/ids.ts";
import { ROOM_CODE_LENGTH } from "../../src/domain/limits.ts";
import type { Profile } from "../../src/domain/members.ts";
import { Room } from "../../src/domain/room.ts";
import type { EndReason, Events, RoomEvent } from "../../src/domain/room-event.ts";
import { aSong, HOUR, MINUTE, roundTrip, SECOND, T0 } from "./builders.ts";

const owner: Profile = { id: personId("owner"), name: "Owner", picture: null };
const ana: Profile = { id: personId("ana"), name: "Ana", picture: null };
const ben: Profile = { id: personId("ben"), name: "Ben", picture: null };
const cat: Profile = { id: personId("cat"), name: "Cat", picture: null };

function startedTitles(log: readonly RoomEvent[]): string[] {
  return log.flatMap((event) => (event.type === "song-started" ? [event.entry.song.title] : []));
}

test("an evening plays through, with the room unloaded before every step", () => {
  const code = parseCode("ABC234", ROOM_CODE_LENGTH);
  if (code === null) {
    throw new Error("Invalid fixture room code");
  }

  let now = T0;
  let room = Room.open({ id: roomId("room"), code, ownerId: owner.id, now });
  let ended: EndReason | null = null;
  const log: RoomEvent[] = [];

  function step(
    action?: () => Events | { readonly ok: false } | undefined,
    { human = false } = {},
  ): void {
    room = Room.restore(roundTrip(room.toSnapshot()));
    const tick = room.tick(now);
    log.push(...tick.events);
    ended = tick.ended;
    if (ended !== null) return;

    if (human) log.push(...room.noteActivity(now).events);
    const result = action?.();
    if (result && "events" in result) log.push(...result.events);
  }

  function add(title: string, by: Profile): void {
    step(() => room.addSong({ entryId: entryId(title), song: aSong(title), by: by.id }), {
      human: true,
    });
  }

  function play(title: string): void {
    const id = playId(title);
    step(() => {
      room.startNext(id, now);
    });
    now += SECOND;
    step(() => room.reportStarted(id, now));
  }

  for (const profile of [owner, ana, ben, cat]) {
    step(() => room.arrive(profile, now), { human: true });
  }
  add("a1", ana);
  add("a2", ana);
  add("b1", ben);

  play("a1");
  now += 3 * MINUTE;
  step(() => room.reportEnded(playId("a1")));

  play("a2");
  now += MINUTE;
  step(() => room.openVote(playId("a2"), ana.id, now), { human: true });
  now += SECOND;
  step(() => room.castVote(playId("a2"), ben.id, "skip", now), { human: true });

  play("b1");
  const pickId = entryId("x");
  step(() => {
    room.askAutoPick(pickId);
  });
  now += SECOND;
  step(() => room.offerAutoPick(pickId, [{ ...aSong("x"), isLive: false }]));
  now += 3 * MINUTE - SECOND;
  step(() => room.reportEnded(playId("b1")));

  play("x");
  now += MINUTE;
  step(() => room.playerLost(now));
  now += MINUTE;
  step(() => room.playerReturned(playId("x"), now));
  now += MINUTE;
  step(() => room.reportEnded(playId("x")));

  now += 72 * HOUR;
  step();

  expect(startedTitles(log)).toEqual(["a1", "a2", "b1", "x"]);
  expect(log.filter((e) => e.type === "song-skipped")).toMatchObject([
    { by: "vote", entry: { song: { title: "a2" } } },
  ]);
  expect(log.filter((e) => e.type === "joined")).toHaveLength(4);
  expect(ended).toBe("inactive");
});
