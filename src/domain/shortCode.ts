import { randomBytes } from "node:crypto";

export const SHORT_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const SHORT_CODE_LENGTH = 7;

export function generateShortCode(): string {
  let code = "";
  const bytes = randomBytes(SHORT_CODE_LENGTH);
  for (const byte of bytes) {
    code += SHORT_CODE_ALPHABET[byte % SHORT_CODE_ALPHABET.length];
  }
  return code;
}
