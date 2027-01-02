/** The note's outlines, in a box 556 by 555. */
export function NoteShapes() {
  return (
    <>
      <path d="M166 -2L314 12.8V446H166ZM312 12.6L540 35.4V137.4L312 114.6ZM312 184.6L554 208.8V310.8L312 286.6ZM312 356.6L540 379.4V481.4L312 458.6Z" />
      <ellipse cx="152" cy="445" rx="152" ry="109" transform="rotate(-16 152 445)" />
    </>
  );
}

/** The name, with its middle "e" drawn as a music note to the letters' own measures. */
export function Logo({ isLink = false }: { isLink?: boolean }) {
  const word = (
    <span class="word" role="img" aria-label="Mueue">
      {/* The dock hides the letters and keeps the note. */}
      <span class="part">
        <span>Mu</span>
      </span>
      <svg class="note" viewBox="0 0 556 555" aria-hidden="true">
        <NoteShapes />
      </svg>
      <span class="part">
        <span>ue</span>
      </span>
    </span>
  );
  if (!isLink) return word;
  return (
    <a class="home-link" href="/">
      {word}
    </a>
  );
}
