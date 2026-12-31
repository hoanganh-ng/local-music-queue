import { useState } from "preact/hooks";
import { pictureAddress } from "./picture-address.ts";

/** Empty alternative text: the title beside the picture already says which song it is. */
export function SongPicture({ videoId, size }: { videoId: string; size: "small" | "large" }) {
  const address = pictureAddress(videoId, size);
  // By address, so that the next song gets its own try.
  const [failed, setFailed] = useState("");
  const shape = `song-picture is-${size}`;
  // An empty box, because a browser may draw a broken-image mark over the plain colour.
  if (failed === address) return <span class={shape} aria-hidden="true" />;
  // Keyed, or the last song's picture would stay until the next one has loaded.
  return (
    <img key={address} class={shape} alt="" src={address} onError={() => setFailed(address)} />
  );
}
