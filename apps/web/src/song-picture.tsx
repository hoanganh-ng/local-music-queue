import { useState } from "preact/hooks";
import { pictureAddress } from "./picture-address.ts";

/** Empty alternative text: the title beside the picture already says which song it is. */
type Props = {
  videoId: string;
  size: "small" | "large";
  /** Loaded only when it comes near what is seen. */
  isLazy?: boolean;
  /** Shown in its place, once it has loaded. */
  sharp?: string | null;
};

/** What YouTube sends for a picture it does not have is this wide. */
const MISSING_WIDTH = 120;

/** Every video's own picture at once, and the sharp one as soon as it turns out to be there. */
export function LargeSongPicture({ videoId }: { videoId: string }) {
  const sharp = pictureAddress(videoId, "sharp");
  const [found, setFound] = useState("");
  const isFound = found === sharp;
  return (
    <>
      <SongPicture videoId={videoId} size="large" sharp={isFound ? sharp : null} />
      {!isFound && (
        <img
          key={sharp}
          hidden
          alt=""
          src={sharp}
          onLoad={({ currentTarget }) => {
            if (currentTarget.naturalWidth > MISSING_WIDTH) setFound(sharp);
          }}
        />
      )}
    </>
  );
}

export function SongPicture({ videoId, size, isLazy, sharp = null }: Props) {
  const address = pictureAddress(videoId, size);
  // By address, so that the next song gets its own try.
  const [failed, setFailed] = useState("");
  const shape = `song-picture is-${size}`;
  // An empty box, because a browser may draw a broken-image mark over the plain colour.
  if (failed === address) return <span class={shape} aria-hidden="true" />;
  // Keyed, or the last song's picture would stay until the next one has loaded.
  return (
    <img
      key={address}
      class={shape}
      alt=""
      // Before the address, or a browser may already have begun to load it.
      loading={isLazy ? "lazy" : undefined}
      src={sharp ?? address}
      onError={() => setFailed(address)}
    />
  );
}
