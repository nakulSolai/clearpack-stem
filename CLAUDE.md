# ClearPack STEM — Project Rules

Full planning context: @docs/CHAT_CONTEXT.md

## Goal
Static, zero-backend AccessED Hacks prototype compiling synthetic STEM assignments (prose + LaTeX) into a single accessible, self-contained offline `.html` study pack (target: under 100 KB raw, hard cap: 200 KB). Deadline: Dec 20, 2026, 5:00 PM EST.

## Hard Architectural Invariants
- **Zero runtime dependencies** in `src/core/` and in exported `.html` files. Use strict TypeScript compiled to vanilla ES2020 JS. No React, no WebAssembly, no external CDN fonts/scripts/styles.
- **No backend or API keys.** Everything runs deterministically client-side and works via `file://` with Wi-Fi disabled.
- **Safe failure on bad input.** Malformed LaTeX must never throw or block export; preserve raw text with an inline accessible warning.
- **Synthetic data only.** Never include real student records, grades, or unverified copyrighted text.

## Accessibility Invariants
- Full keyboard-only navigation (`Tab`, `Enter`, `Escape`, and arrow keys for MathTree).
- Zero hover-only tooltips; all jargon definitions must be keyboard-focusable and dismissible via `Escape`.
- WCAG AAA contrast targets where practical, visible focus rings, and `aria-live="polite"` announcements without duplicate speech.

## Workflow
- Work phase by phase. After each phase: run the verification commands, summarize results and edge cases, and pause for review and a git commit.

## Verification Commands (Run Before Any Phase Sign-off)
- `npm run typecheck`
- `npm test`
- `npm run verify:pack` (generates offline `.html` for all 3 samples and asserts size < 100 KB raw + zero external `http://`/`https://` asset links)
