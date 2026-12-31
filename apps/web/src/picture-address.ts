/**
 * YouTube's still picture of a video. The one read for its colour has its own address, or the
 * browser may reuse a shown copy that the page is not allowed to read.
 */
export function pictureAddress(videoId: string, use: "small" | "large" | "colour"): string {
  const name = use === "large" ? "hqdefault" : "mqdefault";
  const address = `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/${name}.jpg`;
  return use === "colour" ? `${address}?colour` : address;
}
