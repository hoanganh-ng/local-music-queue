import { PLAYER_NAME_MAX } from "./limits.ts";
import { type Outcome, refuse } from "./outcome.ts";

declare const nameBrand: unique symbol;
/** Where a player stands, in its owner's words, such as "IT". */
export type PlayerName = string & { readonly [nameBrand]: true };

const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** One line: control characters and line breaks become spaces, runs of spaces one. Empty is null. */
export function parsePlayerName(
  text: string,
): Outcome<"name-too-long", { readonly name: PlayerName | null }> {
  const line = text.replace(/[\s\p{Cc}]+/gu, " ").trim();
  // Counted as a person sees them: an emoji of several parts is one.
  if (Array.from(characters.segment(line)).length > PLAYER_NAME_MAX) return refuse("name-too-long");
  return { ok: true, name: line === "" ? null : (line as PlayerName) };
}
