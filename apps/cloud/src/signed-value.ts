type Purpose = "session" | "sign-in" | "attempt" | "who";

const encoder = new TextEncoder();

export async function signValue(purpose: Purpose, value: string, key: string): Promise<string> {
  const body = base64Url(encoder.encode(value));
  return `${body}.${await hmac(purpose, body, key)}`;
}

export async function readSigned(
  purpose: Purpose,
  text: string,
  key: string,
): Promise<string | null> {
  const [body = "", tag = "", extra] = text.split(".");
  if (!tag || extra !== undefined) return null;
  const signature = fromBase64Url(tag);
  if (signature === null) return null;

  // Web Crypto compares the HMAC without exposing a byte-by-byte comparison to callers.
  const valid = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(key, "verify"),
    signature,
    message(purpose, body),
  );
  if (!valid) return null;
  const bytes = fromBase64Url(body);
  return bytes === null ? null : new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
}

export async function hmac(purpose: Purpose, value: string, key: string): Promise<string> {
  const tag = await crypto.subtle.sign("HMAC", await hmacKey(key, "sign"), message(purpose, value));
  return base64Url(new Uint8Array(tag));
}

function message(purpose: Purpose, value: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(`${purpose}:${value}`);
}

function hmacKey(key: string, usage: "sign" | "verify"): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

export function base64Url(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    const bytes = Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (byte) =>
      byte.charCodeAt(0),
    );
    // Reject alternate spellings of the same signed bytes.
    return base64Url(bytes) === text ? bytes : null;
  } catch {
    return null;
  }
}
