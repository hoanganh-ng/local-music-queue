import type { Scene } from "./scenes.ts";

/** What the Room scenes are built from. */
type Room = {
  scene: (id: string, name: string, view: object, more?: Partial<Scene>) => Scene;
  guest: object;
  owner: object;
  /** The owner's page as one that can be worked, for the scene with the sound open. */
  heard: NonNullable<Scene["heard"]>;
};

/** What stands around the song and the queue: the dock, the menu, their dialogs and the sound. */
export function frameScenes({ scene, guest, owner, heard }: Room): readonly Scene[] {
  return [
    scene("room-ending", "Room, ending", owner, { press: "End room" }),
    scene("room-invite", "Room, invite", guest, { press: "Invite" }),
    // A wide window opens the dock by focus; a narrow one has a menu instead.
    scene("room-invite-open", "Room, Invite in focus", guest, { focus: "Invite" }),
    scene("room-end-open", "Room, End room in focus", owner, { focus: "End room" }),
    scene("room-menu", "Room, menu, owner", owner, { press: "More" }),
    scene("room-menu-guest", "Room, menu, guest", guest, { press: "More" }),
    scene("room-menu-invite", "Room, invite from the menu", guest, {
      press: "More",
      after: ["Invite people"],
    }),
    scene("room-menu-ending", "Room, ending from the menu", owner, {
      press: "More",
      after: ["End room"],
    }),
    scene("room-sound", "Room, sound open, owner", owner, {
      heard,
      press: "Volume",
    }),
    // The other tab, with the record turning, resting, and without a song. Laptops only.
    scene("room-activity", "Room, activity, owner", owner, { press: "Activity" }),
    scene(
      "room-activity-paused",
      "Room, activity, paused",
      { ...guest, pausedBecause: "owner" },
      { press: "Activity" },
    ),
    scene(
      "room-activity-empty",
      "Room, activity, no song",
      { ...guest, current: null },
      { press: "Activity" },
    ),
  ];
}
