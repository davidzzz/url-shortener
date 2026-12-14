import { randomInt } from "node:crypto";

export const SHORT_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
export const SHORT_CODE_LENGTH = 7;

export function generateShortCode(): string {
  let code = "";
  for (let index = 0; index < SHORT_CODE_LENGTH; index++) {
    code += SHORT_CODE_ALPHABET[randomInt(SHORT_CODE_ALPHABET.length)];
  }
  return code;
}
