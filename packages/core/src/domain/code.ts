declare const codeBrand: unique symbol;
export type Code = string & { readonly [codeBrand]: true };

const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const byteCutoff = Math.floor(256 / alphabet.length) * alphabet.length;

export function makeCode(randomBytes: Uint8Array, length: number): Code | null {
  if (!Number.isInteger(length) || length < 1) {
    return null;
  }

  let code = "";
  for (const byte of randomBytes) {
    if (byte >= byteCutoff) {
      continue;
    }

    code += alphabet.charAt(byte % alphabet.length);
    if (code.length === length) {
      return code as Code;
    }
  }

  return null;
}

export function parseCode(typed: string, length: number): Code | null {
  const code = typed.replace(/[\s-]/g, "").replace(/[a-z]/g, (letter) => letter.toUpperCase());
  if (code.length === 0 || code.length !== length) {
    return null;
  }

  for (const character of code) {
    if (!alphabet.includes(character)) {
      return null;
    }
  }

  return code as Code;
}
