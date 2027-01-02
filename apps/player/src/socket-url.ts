/** The player's live connection, from the cloud address the owner configured. */
export function socketUrl(address: string): string {
  const url = new URL("/api/player", address);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}
