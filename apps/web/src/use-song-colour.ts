import { useLayoutEffect } from "preact/hooks";
import type { Environment } from "./environment.ts";
import { pictureAddress } from "./picture-address.ts";
import { ownColour, type SongColour, songColour } from "./song-colour.ts";

/** Gives the whole page the colour of a song's picture, or our own when there is no song. */
export function useSongColour(environment: Environment, videoId: string | null): void {
  // A layout effect, because its cleanup runs the moment the page goes, not after the next paint.
  useLayoutEffect(() => {
    if (videoId === null) {
      paint(ownColour);
      return;
    }
    // The present colours stay while the picture loads, so nothing flashes between two songs.
    let isWanted = true;
    environment.readPicture(pictureAddress(videoId, "colour")).then(
      (pixels) => {
        if (isWanted) paint(songColour(pixels));
      },
      () => {
        if (isWanted) paint(ownColour);
      },
    );
    return () => {
      isWanted = false;
    };
  }, [environment, videoId]);
}

function paint({ hue, strength }: SongColour): void {
  const { style } = document.documentElement;
  style.setProperty("--h", String(Math.round(hue)));
  style.setProperty("--c", String(Number(strength.toFixed(3))));
}
