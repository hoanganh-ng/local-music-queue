import type { PersonId } from "./ids.ts";
import type { Role } from "./members.ts";
import type { QueueEntry } from "./queue.ts";

export type Action =
  | "search"
  | "add-song"
  | "remove-any-song"
  | "skip-directly"
  | "vote"
  | "move-song"
  | "control-playback"
  | "switch-auto-queue"
  | "end-room";

const permissions: Record<Action, Record<Role, boolean>> = {
  search: { guest: true, owner: true },
  "add-song": { guest: true, owner: true },
  "remove-any-song": { guest: false, owner: true },
  "skip-directly": { guest: false, owner: true },
  vote: { guest: true, owner: false },
  "move-song": { guest: false, owner: true },
  "control-playback": { guest: false, owner: true },
  "switch-auto-queue": { guest: false, owner: true },
  "end-room": { guest: false, owner: true },
};

export function isAllowed(role: Role, action: Action): boolean {
  return permissions[action][role];
}

export function actionsOf(role: Role): readonly Action[] {
  return (Object.keys(permissions) as Action[]).filter((action) => isAllowed(role, action));
}

export function mayRemove(role: Role, by: PersonId, entry: QueueEntry): boolean {
  return isAllowed(role, "remove-any-song") || (entry.addedBy !== "auto" && entry.addedBy === by);
}
