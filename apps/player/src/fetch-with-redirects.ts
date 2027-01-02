const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export async function fetchWithRedirects(
  fetch: typeof globalThis.fetch,
  address: string,
  ms: number,
  allowLocalHttp = false,
) {
  let url = new URL(address);
  const signal = AbortSignal.timeout(ms);
  for (let hops = 0; hops <= 5; hops++) {
    const local = allowLocalHttp && url.protocol === "http:" && url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !local) throw new Error("Unsafe release address.");
    const response = await fetch(url.href, { redirect: "manual", signal });
    const location = response.headers.get("location");
    if (!REDIRECTS.has(response.status) || !location) return { response, url };
    await response.body?.cancel();
    url = new URL(location, url);
  }
  throw new Error("Too many redirects.");
}
