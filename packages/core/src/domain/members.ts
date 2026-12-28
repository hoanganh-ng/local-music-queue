import type { EpochMs, PersonId } from "./ids.ts";
import { SEEN_WINDOW_MS } from "./limits.ts";

export type Role = "owner" | "guest";
export type Profile = {
  readonly id: PersonId;
  readonly name: string;
  readonly picture: string | null;
};
export type Member = Profile & {
  readonly role: Role;
  readonly isHere: boolean;
  readonly lastSeenAt: EpochMs;
};
export type MembersSnapshot = { readonly ownerId: PersonId; readonly members: readonly Member[] };

export class Members {
  readonly #ownerId: PersonId;
  readonly #members: Map<PersonId, Member>;

  private constructor(snapshot: MembersSnapshot) {
    this.#ownerId = snapshot.ownerId;
    this.#members = new Map(snapshot.members.map((member) => [member.id, { ...member }]));
  }

  static of(ownerId: PersonId): Members {
    return new Members({ ownerId, members: [] });
  }

  static restore(s: MembersSnapshot): Members {
    return new Members(s);
  }

  toSnapshot(): MembersSnapshot {
    return { ownerId: this.#ownerId, members: this.all };
  }

  get all(): readonly Member[] {
    return Array.from(this.#members.values(), (member) => ({ ...member }));
  }

  arrive(profile: Profile, now: EpochMs): { readonly isFirstTime: boolean } {
    const { id, name, picture } = profile;
    const isFirstTime = !this.#members.has(id);
    this.#members.set(id, {
      id,
      name,
      picture,
      role: id === this.#ownerId ? "owner" : "guest",
      isHere: true,
      lastSeenAt: now,
    });
    return { isFirstTime };
  }

  leave(id: PersonId, now: EpochMs): void {
    const member = this.#members.get(id);
    if (member?.isHere) {
      this.#members.set(id, { ...member, isHere: false, lastSeenAt: now });
    }
  }

  roleOf(id: PersonId): Role | null {
    return this.#members.get(id)?.role ?? null;
  }

  guestsSeen(now: EpochMs): readonly PersonId[] {
    const guests: PersonId[] = [];
    const cutoff = now - SEEN_WINDOW_MS;
    for (const member of this.#members.values()) {
      if (member.role === "guest" && (member.isHere || member.lastSeenAt >= cutoff)) {
        guests.push(member.id);
      }
    }
    return guests;
  }
}
