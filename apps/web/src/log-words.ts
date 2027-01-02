import type { LogLine } from "@lmq/protocol/log-line.ts";

type Words = { readonly words: string; readonly title: string | null };
type Author = { readonly name: string; readonly isMine: boolean };

const whole = (words: string): Words => ({ words, title: null });
const small = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** What a line says. In a bubble the title stands apart; a plain line is one sentence. */
export function wordsOf({ event }: LogLine): Words {
  switch (event.type) {
    case "song-added":
      return { words: "Added", title: event.entry.title };
    case "song-removed":
      return { words: "Removed", title: event.entry.title };
    case "song-moved":
      return { words: "Moved", title: event.entry.title };
    case "song-skipped":
      if (event.by === null) return whole(`Guests skipped ${event.entry.title}`);
      return { words: "Skipped", title: event.entry.title };
    case "paused":
      return whole("Paused the music");
    case "resumed":
      return whole("Resumed the music");
    case "room-woke":
      return whole("Woke the room");
    case "auto-queue-switched":
      return whole(`Switched auto queue ${event.enabled ? "on" : "off"}`);
    case "joined":
      return whole(`${event.person} joined`);
    case "auto-picked":
      return whole(`Auto queue picked ${event.entry.title}`);
    case "song-started":
      return whole(`${event.entry.title} started`);
    case "song-failed":
      return whole(`${event.entry.title} would not play: ${small(event.why)}`);
    case "vote-opened":
      return whole("A vote to skip started");
    case "vote-closed":
      return whole(`Vote to skip: ${event.totals.skip} skip, ${event.totals.keep} keep`);
    case "auto-queue-rested":
      return whole("Auto queue is resting");
    case "auto-queue-woke":
      return whole("Auto queue is back");
    case "paused-after-failures":
      return whole("The music stopped after songs would not play");
    case "player-lost":
      return whole("The speaker disconnected");
    case "player-returned":
      return whole("The speaker is back");
  }
}

/** Who did it, for a line that is a person's message. Null for what the room tells. */
export function authorOf({ event }: LogLine): Author | null {
  if (!("by" in event) || event.by === null) return null;
  return { name: event.by, isMine: event.isMine };
}

/** Whether another person did it. Nobody knows who opened a vote, so that is not one of these. */
export function isByAnother({ event }: LogLine): boolean {
  if (!("isMine" in event) || event.isMine) return false;
  return !("by" in event) || event.by !== null;
}

/** The whole sentence for a screen reader, which sees neither sides nor circles. */
export function sentenceOf(line: LogLine): string {
  const { words, title } = wordsOf(line);
  const author = authorOf(line);
  if (author === null) {
    return line.event.type === "joined" && line.event.isMine ? "You joined" : words;
  }
  const said = `${author.isMine ? "You" : author.name} ${small(words)}`;
  return title === null ? said : `${said} ${title}`;
}
