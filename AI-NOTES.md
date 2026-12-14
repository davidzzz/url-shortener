This is the main prompt that I feed to AI. I use Github Copilot for this. Replace id with specific code, such as FR-1, NFR-1.

```
Implement ONE requirement from `SPEC.md` for this TypeScript/Node.js URL Shortener.

Target Requirement ID: <id>
Read `SPEC.md` to retrieve the exact Given/When/Then rule for `<id>`, plus the OpenAPI HTTP contract, `LinkRepository` interface and atomicity/error contracts, zero-IP/PII privacy rules (NFR-1), and `X-Processing-Time-Micros` observability rules (NFR-2).

Rules:
- Implement ONLY `<id>` and minimal supporting wiring needed to compile and test it.
- Do not implement other requirements, invent extra abstractions, or touch unrelated code.
- Keep functions short, strictly typed (`strict: true`), and storage swappable via `LinkRepository` without business-logic edits.
- Add targeted test(s) for `<id>` and return the updated Traceability Matrix row (`Verification Test(s)` and `Test Type`).
- Link the test to requirement code

Output:
1. Files & edge cases
2. Code & tests
3. Traceability Matrix row for `<id>`
4. Typecheck, lint, and test commands
```

What I accept: Most of the code generation. Since I explicitly tell AI to do exactly one requirement, the result is more accurate.
What I reject or rewrote:
- Change the test filename from specific code like fr1.test.ts into create-short-link.test.ts.
- Remove any of the specific codes from `describe` in test files.
- Moving `AlternateLinkRepository` that was originally created inside `test` folder into existing `repositories` folder.
