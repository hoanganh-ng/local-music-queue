import { NoteShapes } from "./logo.tsx";

/** The picture of "Vote to skip": the logo's note and a bar make the skip sign together. */
export function SkipNote() {
  return (
    <svg class="icon is-skip-note" viewBox="0 0 726 556" aria-hidden="true">
      <g class="pushes">
        <NoteShapes />
      </g>
      <rect class="pushed" x="630" y="0" width="96" height="554" rx="48" />
    </svg>
  );
}
