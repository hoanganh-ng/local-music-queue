import { expect, test } from "vitest";
import { placesIn } from "../src/installed/places.ts";

test("places sit under a home folder with a space in its name", () => {
  const places = placesIn("/tmp/a home", "/tmp/run");
  expect(places.folder).toBe("/tmp/a home/.local/share/local-music-queue");
  expect(places.versions).toBe("/tmp/a home/.local/share/local-music-queue/versions");
  expect(places.current).toBe("/tmp/a home/.local/share/local-music-queue/current");
  expect(places.previous).toBe("/tmp/a home/.local/share/local-music-queue/previous");
  expect(places.switcher).toBe("/tmp/a home/.local/share/local-music-queue/switcher");
  expect(places.switchFile).toBe("/tmp/a home/.local/share/local-music-queue/switch.json");
  expect(places.lastSwitch).toBe("/tmp/a home/.local/share/local-music-queue/last-switch.json");
  expect(places.command).toBe("/tmp/a home/.local/bin/mueue");
  expect(places.units).toBe("/tmp/a home/.config/systemd/user");
  expect(places.snapProfile).toBe("/tmp/a home/snap/brave/common/local-music-queue");
  expect(places.state).toBe("/tmp/run/mueue/state.json");
});
