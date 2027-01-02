/** Not every video has the sharp one. */
type PictureUse = "small" | "large" | "sharp" | "colour";

/**
 * YouTube's still picture of a video. The one read for its colour has its own address, or the
 * browser may reuse a shown copy that the page is not allowed to read.
 */
export function pictureAddress(videoId: string, use: PictureUse): string {
  const name = {
    small: "mqdefault",
    large: "hqdefault",
    sharp: "maxresdefault",
    colour: "mqdefault",
  }[use];
  const address = `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/${name}.jpg`;
  return use === "colour" ? `${address}?colour` : address;
}
