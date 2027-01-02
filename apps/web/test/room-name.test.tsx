// @vitest-environment happy-dom
import { afterEach, expect, test } from "vitest";
import { roomView, until } from "./stand-ins.ts";
import { type Answer, tab } from "./tab.tsx";

afterEach(() => {
  resize(1024);
  document.documentElement.removeAttribute("style");
});

function resize(width: number) {
  const { happyDOM } = window as unknown as {
    happyDOM: { setViewport: (size: { width: number; height: number }) => void };
  };
  happyDOM.setViewport({ width, height: 768 });
}

const guest = { name: "IT", speaker: null };
const owner = { name: "IT", speaker: "p1", role: "owner", actions: ["end-room"] };

async function room(changes: Record<string, unknown>, routes: Record<string, Answer> = {}) {
  const joined: Answer = [200, { room: "room-1" }];
  const page = tab("/r/ABCDEF", { "POST /api/join": joined, ...routes });
  const socket = await page.socket();
  socket.accept("person-1", roomView(changes));
  await until(() => page.root.querySelector(".room") !== null);
  return { page, socket };
}

type Tab = ReturnType<typeof tab>;
const roomName = (page: Tab) => page.root.querySelector(".room-name")?.textContent;
const heading = (page: Tab) => page.root.querySelector("dialog[open] h2")?.textContent;
const named = (page: Tab, label: string) =>
  page.root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const inMenu = (page: Tab) =>
  [...page.root.querySelectorAll(".menu button")].map((each) => each.textContent);
const openMenu = async (page: Tab) => {
  named(page, "More")?.click();
  await until(() => page.root.querySelector(".menu") !== null);
};

test("a named room shows its name to guests, without a pencil", async () => {
  const { page } = await room(guest);
  // A screen reader hears "Room IT".
  expect(roomName(page)).toBe("Room IT");
  expect(page.root.querySelector(".room-name .spoken")?.textContent).toBe("Room ");
  expect(named(page, "Rename")).toBeNull();
  expect(page.text()).not.toContain("ABCDEF");
});

test("the owner renames the room with the pencil, and everyone sees it", async () => {
  const { page, socket } = await room(owner, { "POST /api/name-speaker": [503] });
  named(page, "Rename")?.click();
  await until(() => heading(page) === "Name this speaker");
  const field = page.field("Where does it stand?");
  if (field == null) throw new Error("No field");
  expect(field.value).toBe("IT");
  field.value = "Kitchen";
  await page.click("Save", "dialog");
  const why = () => page.root.querySelector('dialog[open] [role="alert"]')?.textContent;
  await until(() => why() === "Something went wrong. Try again.");
  expect(field.value).toBe("Kitchen");
  page.cloud.routes["POST /api/name-speaker"] = [200, {}];
  await page.click("Save", "dialog");
  await until(() => heading(page) === undefined);
  expect(page.bodies.at(-1)).toEqual({ pairing: "p1", name: "Kitchen" });
  expect(document.activeElement).toBe(named(page, "Rename"));
  // The name itself comes with the room's view, as for everyone.
  expect(roomName(page)).toBe("Room IT");
  socket.tell({ type: "room", view: roomView({ ...owner, name: "Kitchen" }) as never });
  await until(() => roomName(page) === "Room Kitchen");
  // Home offers the way back by the new name.
  expect(JSON.parse(localStorage.getItem("rooms") ?? "")).toEqual([
    ["ABCDEF", "room-1", "Kitchen"],
  ]);
});

test("a room without a name shows its code", async () => {
  // A room from before the deploy says neither.
  const { page, socket } = await room({ role: "owner" });
  expect(roomName(page)).toBe("Room ABCDEF");
  expect(named(page, "Rename")).toBeNull();
  socket.tell({ type: "room", view: roomView({ ...owner, name: null }) as never });
  await until(() => named(page, "Rename") !== null);
  expect(roomName(page)).toBe("Room ABCDEF");
});

test("the phone's menu has Rename for the owner only", async () => {
  resize(390);
  const { page, socket } = await room(owner);
  expect(page.root.querySelector(".phone .code")).toBeNull();
  expect(page.root.querySelector(".phone .name")?.textContent).toBe("Room IT");
  await openMenu(page);
  expect(inMenu(page)).toEqual(["Invite people", "Rename", "End room"]);
  await page.click("Rename");
  await until(() => heading(page) === "Name this speaker");
  await page.click("Cancel", "dialog");
  await until(() => heading(page) === undefined);
  expect(document.activeElement).toBe(named(page, "More"));
  socket.tell({ type: "room", view: roomView(guest) as never });
  await until(() => page.root.querySelector(".controls") === null);
  await openMenu(page);
  expect(inMenu(page)).toEqual(["Invite people"]);
});

test("Invite names the room and keeps the code", async () => {
  const { page } = await room(guest);
  await page.click("Invite");
  await until(() => heading(page) === "Invite people to IT");
  expect(page.root.querySelector("dialog[open] .room-code")?.textContent).toBe("ABCDEF");
});
