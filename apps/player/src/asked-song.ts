import { chmodSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PlayId } from "@lmq/core/domain/ids.ts";

/** When a play was first asked for, kept on disk so a restart still counts from then. */
export class AskedSong {
  readonly #path: string;

  constructor(folder: string) {
    this.#path = join(folder, "asked.json");
  }

  firstAskedAt(play: PlayId, now: number): number {
    const kept = this.#read();
    if (kept !== null && kept.play === play && kept.at <= now) return kept.at;
    this.#write(play, now);
    return now;
  }

  started(play: PlayId): void {
    const kept = this.#read();
    if (kept === null || kept.play !== play) return;
    try {
      unlinkSync(this.#path);
    } catch {
      // A start that already happened must still be reported if the disk cannot forget the song.
    }
  }

  #read(): { play: string; at: number } | null {
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.#path, "utf8"));
      if (typeof parsed !== "object" || parsed === null) return null;
      const play = "play" in parsed ? parsed.play : undefined;
      const at = "at" in parsed ? parsed.at : undefined;
      if (typeof play !== "string" || play === "") return null;
      if (typeof at !== "number" || !Number.isFinite(at)) return null;
      return { play, at };
    } catch {
      return null;
    }
  }

  #write(play: PlayId, at: number): void {
    try {
      writeFileSync(this.#path, JSON.stringify({ play, at }), { mode: 0o600 });
      chmodSync(this.#path, 0o600);
    } catch {
      // The music must go on even if the disk cannot keep when the song was asked for.
    }
  }
}
