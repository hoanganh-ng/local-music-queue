import { useId } from "preact/hooks";

// A hand that points at a bar: together they are the skip sign.
const hand =
  "M8 35.5C14.5 35 20 30.8 26 26C31 22.5 35 17 39 12C43 7 51 8.5 51.5 14.5C51.8 18.5 49.5 22 47 25.5C60 25 73 25 84 26C92.5 27 92.5 39.5 84 40C77 40.5 70 40.8 63 41C70 42 70 52.8 62.5 53.2C68.5 54.3 68 64 60.5 64.5C65 66 63.5 74.5 56 75C45 76 34 77 26 72C20 68.5 14 67.3 8 67C5.5 67 4 65.5 4 63V39.5C4 37 5.5 35.6 8 35.5Z";
const creases =
  "M44 40.5C50 41.5 57 41.4 64 41M46 52.8C51 53.7 57 53.7 63 53.2M45 64.2C50 65 55 65 61 64.5M47 25.5C43 29 39 31 34.5 32";

/** The picture of "Vote to skip". It pushes the bar while its button is reached for. */
export function VotingHand() {
  // Each one on the page needs a mask of its own. The creases are cut out, so that what is behind
  // the button shows through them.
  const id = useId();
  return (
    <svg class="icon is-hand" viewBox="0 0 108 84" aria-hidden="true">
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="108" height="84">
        <path d={hand} fill="#fff" />
        <path d={creases} fill="none" stroke="#000" stroke-width="3.4" stroke-linecap="round" />
      </mask>
      <g class="pushes">
        <rect width="108" height="84" fill="currentColor" mask={`url(#${id})`} />
      </g>
      <path class="pushed" d="M101 13v58" stroke="currentColor" stroke-width="10" />
    </svg>
  );
}
