import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { useLayoutEffect, useRef } from "preact/hooks";
import type { RoomConnection } from "./room-connection.ts";
import { SongPicture } from "./song-picture.tsx";

type Props = {
  connection: RoomConnection;
  view: RoomView;
  chosen: string;
  /** Whether results lie over it. */
  isCovered: boolean;
};

// The record's width, which the style sheet has too.
const width = 60;

/**
 * The record that lies on the open tab. It turns while music plays and it can be seen. It stands beside the tabs, in
 * the same row, and rolls along it.
 */
export function TabRecord({ connection, view, chosen, isCovered }: Props) {
  const disc = useRef<HTMLSpanElement>(null);
  useRoll(disc, chosen);
  const { current } = view;
  const isPlaying =
    !isCovered &&
    current !== null &&
    !current.isStarting &&
    view.pausedBecause === null &&
    view.isSpeakerOnline &&
    connection.state.status === "open";

  return (
    <span class={isPlaying ? "record is-playing" : "record"} aria-hidden="true" ref={disc}>
      {/* Only this turns: the record's shadow must keep falling straight down. */}
      <span class="disc">
        {current === null ? (
          <span class="song-picture is-small" />
        ) : (
          <SongPicture videoId={current.song.videoId} size="small" />
        )}
        <i />
      </span>
    </span>
  );
}

/** Puts the record on the chosen tab's place, turned by as far as it has rolled. */
function useRoll(disc: preact.RefObject<HTMLSpanElement | null>, chosen: string) {
  // Again for each choice: the place to aim at is another.
  useLayoutEffect(() => {
    const record = disc.current;
    const row = record?.parentElement;
    if (!record || !row) return;
    const aim = () => {
      const slot = row.querySelector<HTMLElement>('[aria-selected="true"] .slot');
      if (slot === null) return;
      // From where both are drawn: which element is positioned must not matter.
      const x = slot.getBoundingClientRect().left - row.getBoundingClientRect().left;
      const isStill = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const turn = isStill ? 0 : (x / (Math.PI * width)) * 360;
      // It is first put in its place, and rolls only from then on.
      if (record.style.transform !== "") record.setAttribute("data-rolls", "");
      record.style.transform = `translateX(${x}px)`;
      const turning = record.querySelector<HTMLElement>(".disc");
      if (turning) turning.style.transform = `rotate(${turn}deg)`;
    };
    // The letters of the tabs change their width after a choice, and with a font that comes late.
    const afterLetters = (event: TransitionEvent) => {
      if (event.propertyName.startsWith("font")) aim();
    };
    aim();
    row.addEventListener("transitionend", afterLetters);
    document.fonts?.addEventListener("loadingdone", aim);
    void document.fonts?.ready.then(aim);
    window.addEventListener("resize", aim);
    return () => {
      row.removeEventListener("transitionend", afterLetters);
      document.fonts?.removeEventListener("loadingdone", aim);
      window.removeEventListener("resize", aim);
    };
  }, [chosen, disc]);
}
