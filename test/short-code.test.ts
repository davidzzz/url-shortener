import { describe, expect, it } from "vitest";
import {
  generateShortCode,
  SHORT_CODE_ALPHABET,
  SHORT_CODE_LENGTH,
} from "../src/domain/shortCode";

describe("FR-4 Short-Code Alphabet", () => {
  it("[FR-4][NFR-1] uses exactly 30 unambiguous uppercase characters", () => {
    expect(SHORT_CODE_ALPHABET).toBe("23456789ABCDEFGHJKMNPQRSTVWXYZ");
    expect(SHORT_CODE_ALPHABET).toHaveLength(30);
    expect(SHORT_CODE_ALPHABET).not.toMatch(/[0O1ILU]/);
  });

  it("[FR-4][NFR-1] generates seven-character codes from the allowed alphabet", () => {
    for (let sample = 0; sample < 100; sample++) {
      const code = generateShortCode();

      expect(code).toHaveLength(SHORT_CODE_LENGTH);
      expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{7}$/);
      for (const character of code) {
        expect(SHORT_CODE_ALPHABET).toContain(character);
      }
    }
  });
});
