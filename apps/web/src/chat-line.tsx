import type { LogLine } from "@lmq/protocol/log-line.ts";
import { authorOf, sentenceOf, wordsOf } from "./log-words.ts";
import { SongPicture } from "./song-picture.tsx";

// The reader's own way of writing the time, in their own time zone.
const timeOfDay = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const letters = new Intl.Segmenter();

type Props = {
  line: LogLine;
  isTimed: boolean;
  /** The first and the last of one person's messages in a row. */
  isFirst: boolean;
  isLast: boolean;
};

/** One line of the chat: a person's message, or a plain line for what the room did. */
export function ChatLine({ line, isTimed, isFirst, isLast }: Props) {
  const author = authorOf(line);
  const time = isTimed && (
    <time dateTime={new Date(line.at).toISOString()}>{timeOfDay.format(line.at)}</time>
  );
  if (author === null) {
    return (
      <li class="told">
        {time}
        <Told line={line} />
      </li>
    );
  }
  const { words, title } = wordsOf(line);
  return (
    <li class={author.isMine ? "says is-mine" : "says"}>
      {time}
      <span class="spoken">{sentenceOf(line)}</span>
      {!author.isMine && isFirst && (
        <span class="who" aria-hidden="true">
          {author.name}
        </span>
      )}
      {!author.isMine && isLast && <Face name={author.name} />}
      {/* What the page keeps in place while the chat changes around it is marked by cursor. */}
      <div class="bubble" aria-hidden="true" data-cursor={line.cursor}>
        {"entry" in line.event && (
          <SongPicture videoId={line.event.entry.videoId} size="small" isLazy />
        )}
        <span>
          {words}
          {title !== null && (
            <>
              {" "}
              <b>{title}</b>
            </>
          )}
        </span>
      </div>
    </li>
  );
}

function Told({ line }: { line: LogLine }) {
  const { words } = wordsOf(line);
  const sentence = sentenceOf(line);
  return (
    <p data-cursor={line.cursor}>
      {sentence === words ? (
        words
      ) : (
        <>
          <span aria-hidden="true">{words}</span>
          <span class="spoken">{sentence}</span>
        </>
      )}
    </p>
  );
}

/** The first letter as people see it, on a colour that the name alone decides. */
function Face({ name }: { name: string }) {
  const [first] = letters.segment(name.trim());
  const hue = [...name].reduce((sum, each) => (sum * 31 + (each.codePointAt(0) ?? 0)) % 360, 0);
  return (
    <span class="face" aria-hidden="true" style={{ "--face-hue": hue }}>
      {first?.segment}
    </span>
  );
}
