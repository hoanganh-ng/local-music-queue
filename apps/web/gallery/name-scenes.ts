import type { Scene } from "./scenes.ts";

type Made = {
  scene: (id: string, name: string, view: object, more?: Partial<Scene>) => Scene;
  guest: object;
  owner: object;
};

const short = { name: "IT" };
const long = { name: "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW" };

/** A room with its speaker's name, as the guest and as the owner see it. */
export function nameScenes({ scene, guest, owner }: Made): readonly Scene[] {
  const mine = { ...owner, speaker: "pairing-1" };
  return [
    scene("room-named", "Room, named", { ...guest, ...short }),
    scene("room-named-owner", "Room, named, owner", { ...mine, ...short }),
    scene("room-named-long", "Room, a name of 40 letters", { ...guest, ...long }),
    scene("room-named-long-owner", "Room, a name of 40 letters, owner", { ...mine, ...long }),
    scene("room-named-vietnamese", "Room, a long Vietnamese name, owner", {
      ...mine,
      name: "Phòng nghỉ tầng ba, cạnh cửa sổ lớn nhất",
    }),
    scene("room-named-arabic", "Room, an Arabic name, owner", {
      ...mine,
      name: "غرفة الاستراحة بجانب المطبخ",
    }),
    scene("room-unnamed-owner", "Room without a name, owner", { ...mine, name: null }),
    scene("room-rename", "Room, naming its speaker", { ...mine, ...short }, { press: "Rename" }),
    scene(
      "room-rename-phone",
      "Room, Rename in the menu",
      { ...mine, ...short },
      {
        press: "More",
        after: ["Rename"],
      },
    ),
    scene(
      "room-invite-long",
      "Room, Invite with a name of 40 letters",
      { ...guest, ...long },
      {
        press: "More",
        after: ["Invite people"],
      },
    ),
    scene(
      "room-invite-vietnamese",
      "Room, Invite with a long Vietnamese name",
      { ...guest, name: "Phòng nghỉ tầng ba, cạnh cửa sổ lớn nhất" },
      { press: "More", after: ["Invite people"] },
    ),
    scene(
      "room-invite-named",
      "Room, Invite with a name",
      { ...guest, ...short },
      {
        press: "Invite",
      },
    ),
  ];
}
