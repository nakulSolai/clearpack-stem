# ClearPack STEM — Planning Context (from the user's Gemini chat)

Source: the user's Gemini conversation "AccessED Hackathon Requirements"
(read directly in the browser on 2026-12-18; all four turns loaded, so the
link-verification rule passes: it names "ClearPack STEM", "MathTree",
"PromptClear" and "Sub-200 KB Study Pack").
This file is a faithful, condensed record of the decisions in that chat, so
the build does not depend on the share link staying readable.

---

## 1. Hackathon facts (AccessED Hacks, Devpost)

- **Deadline:** Dec 20, 2026 @ 5:00 PM EST (Devpost header, confirmed in browser).
  - The Requirements copy still says "build during October 17–November 20, 2026,
    submit by November 20". This looks like stale copy from a schedule change.
    Everything in this repo is built from 2026-12-18 onward, so it is all event work.
  - Garbled line on the page: "Do not submit private student records, real grades, November 22."
    Rule of thumb: synthetic data only.
- **Brief:** a small, working tool that removes **one specific barrier** between a
  person and an opportunity to learn. Any stack. Solo or team (this project: solo).
- **Four "doors"** (framing, not tracks): Understand, Interact, Connect, Afford.
- **Submission package (all required):**
  1. Project page: name, short pitch, every team member.
  2. Learning story: problem, intended users, solution, tools, challenges, what you
     learned, and **one concrete before-and-after example**.
  3. Something to evaluate: working demo link, downloadable build, or recorded
     walkthrough + simple setup instructions + limitations.
  4. Visual evidence: screenshots (2–3 min video optional; captions/transcript if used).
  5. Transparent credits: source link; disclose libraries, datasets, assets,
     **AI assistance**, and pre-existing work.
- **Judging:** four criteria, equal weight, 1–5 each. **Technical complexity alone
  earns no bonus.**
  1. Barrier Removed — specific obstacle, credible before-and-after, real constraints.
  2. Learning Value — concrete learning task; no unsupported outcome claims.
  3. Inclusive Experience — readable, clear language, keyboard access, alternative
     formats, low-bandwidth; **honest testing evidence**.
  4. Working Prototype & Explanation — core task works, thoughtful implementation,
     clear demo, credits, limitations.

## 2. The three ideas that were combined

1. **MathTree** (Interact + Understand) — keyboard-navigable equation explorer.
   Screen readers flatten equations ("x plus 1 over y plus 2"); nested fractions and
   radicals overload working memory. Arrow keys walk the expression tree
   (Down = enter child, Up = parent, Left/Right = siblings), high-contrast focus,
   unambiguous spoken descriptions (ARIA + optional Web Speech), structural labels
   ("fraction numerator", "exponent"). Before/after: `\frac{-b + \sqrt{b^2 - 4ac}}{2a}`
   — "where does the root end?" → step through the tree at your own pace.
   Risk: arbitrary LaTeX macros break a weekend parser → strict subset + clear error.
2. **Sub-200 KB Study Pack** (Connect + Afford) — offline lesson compiler.
   Paste OER text/Markdown → one self-contained HTML file (< 200 KB) that works fully
   offline: semantic headings, font/spacing/high-contrast toggles, keyboard self-check
   cards, live before-vs-after byte meter. Risk: CORS blocks live URL fetching → use
   pasted/uploaded samples. Validate with DevTools Slow 3G + Offline + Lighthouse.
3. **PromptClear** (Understand + Interact) — plain-language assignment deconstructor.
   Inline keyboard-accessible jargon definitions; extracted checklist separating
   **actions, constraints, deadlines** with clickable source-sentence highlights;
   "One Step at a Time" focus mode. Deterministic (rules + lexicon), no API risk.
   Risk: rules miss oddly phrased rubrics → every item links to its source sentence so
   misses are visible; report misses in Limitations.

## 3. Unified architecture: "ClearPack STEM"

- **Learner & task:** a STEM student with low vision, ADHD, or intermittent
  connectivity reading and planning a dense online STEM assignment (prose + academic
  jargon + LaTeX equations).
- **Single core barrier:** bloated online course pages trap math notation, assignment
  requirements, and dense academic phrasing behind heavy downloads and
  screen-reader-hostile markup.

Four-stage client-side pipeline (zero backend):

```
[1. Ingest]  Synthetic OER / assignment (Markdown + $LaTeX$)
      │
[2. Deterministic core engine (pure TS, ~500 LOC)]
      ├── MathTree parser  → expression AST + spoken ARIA descriptions
      ├── PromptClear pass → jargon glossary hits + action/constraint/deadline items
      └── Source mapper    → stable IDs linking checklist items to prose
      │
[3. Live Studio UI]  preview + before/after byte meter
      │
[4. Single-file compiler (Blob export)]
      └── self-contained offline .html (target 25–60 KB raw; must be < 100 KB; cap 200 KB)
          • semantic HTML + inline accessible CSS (high contrast, spacing)
          • small inline JS (< ~10 KB) for keyboard MathTree + focus checklist
```

### WebAssembly / language decision (settled)
No WebAssembly. For DOM/text work at this size, vanilla JS is smaller and faster:
browsers ship the JS engine for 0 bytes; Wasm must ship its own code + glue; inside
a single `file://` HTML it must be Base64-inlined (+33%); and Wasm cannot touch the
DOM/ARIA directly, so strings get copied across the JS–Wasm boundary. Build in
**strict TypeScript compiled to zero-dependency vanilla ES2020 JS**. Keep the
parser/analyzer modules pure (string in → JSON out) so a Rust/Zig batch compiler
could replace them later without touching the viewer.

### Scope guardrails

| Module | Build (MVP) | Cut (document in LIMITATIONS.md) |
|---|---|---|
| MathTree | `\frac`, `\sqrt`, `^`, `_`, `\sum`, `\int`, `( )`, `+ - * =`, numbers, identifiers | matrices, `\newcommand`, aligned environments |
| PromptClear | ~75-term academic lexicon + regex/verb action & date extractor with source links | LLM summarization, arbitrary rubric inference |
| Offline Pack | paste/load 3 synthetic samples → single HTML download + live KB meter | live URL scraping (CORS), PDF parsing |

Also cut: WebAssembly, any LLM/API calls, backend, external CDN fonts/scripts/styles.

### Synthetic samples (`src/samples/`)
- `calculus_pset.md` — multi-part calculus problem set: fractions, radicals, exponents,
  integrals, hidden submission constraints.
- `physics_lab.md` — lab prompt dense with jargon ("synthesize", "propagated
  uncertainty", "scaffolded peer critique") and deliverable deadlines.
- `oer_chapter.md` — short CC-style OER excerpt: prose, inline/display math, review questions.

### Core engine (`src/core/`, pure functions, no DOM)
- `mathTree.ts` — recursive-descent tokenizer + parser for the subset above; stable node
  IDs; unambiguous plain-language speech ("fraction numerator", "end of square root").
  Unsupported commands or unclosed braces → structured fallback node with raw text +
  warning. **Never throws.**
- `promptClear.ts` — ~75-term jargon lexicon + deterministic extractor for
  **Actions / Constraints / Deadlines**, each with an exact `sourceSentenceId`.
- `compiler.ts` — compiles parsed content into one self-contained `.html` with semantic
  HTML, inline accessible CSS (font size, line spacing, high-contrast/dark toggles,
  print styles) and an inline vanilla JS viewer (< 10 KB) providing:
  - MathTree keyboard walker: ArrowDown child, ArrowUp parent, ArrowLeft/Right siblings,
    Home root; synchronized focus highlight; `aria-live="polite"`; optional Web Speech.
  - Keyboard-accessible jargon disclosures (no hover-only), "One Step at a Time" focus
    checklist linked to source sentences.

### Studio UI (`src/studio/`)
Load a sample or paste Markdown + `$LaTeX$`; live preview of the compiled pack;
**before vs. after byte meter** (bloated web-page baseline + raw input vs. compiled
`.html` bytes); one-click download.

## 4. Schedule (Gemini anchored it to CST; the user's PC is on EST)
Deadline 5:00 PM EST Sun Dec 20. Target freeze 4:00 PM EST (1 h buffer).
1. Repo, samples, AST spec (~2 h) → sleep.
2. MathTree parser + keyboard walker (~6 h).
3. PromptClear deterministic pass (~5 h).
4. Single-file compiler + byte meter (~4 h) → **hard feature freeze** at end of Saturday;
   if an analyzer is behind, disable it cleanly and polish the working pipeline → sleep.
5. Accessibility & offline proof (~4 h): deploy static studio; keyboard-only pass;
   NVDA on the exported file; DevTools Slow 3G + Offline; Lighthouse; byte sizes.
6. Devpost story, screenshots, optional captioned video, limitations, AI disclosure (~3 h).

## 5. Validation checklist (pass/fail)
- **Byte budget:** exported `.html` for the longest sample < 100 KB raw.
- **True offline:** Wi-Fi off, open the exported file via `file://` in a fresh window —
  zero console errors, zero network requests.
- **MathTree accuracy:** stepping `\frac{-b + \sqrt{b^2 - 4ac}}{2a}` visits
  numerator → -b → + → sqrt → radicand → denominator in tree order, no mouse.
- **Screen reader:** at least one verified NVDA run; live regions announce node roles
  without duplicate speech.
- **Graceful failure:** `\frac{a+b` shows an inline warning; the rest of the pack still compiles.
- `verify:pack` must fail (non-zero exit) if any pack > 100 KB, contains external
  `<script src=`, `<link href="http`, `@import url(` references, or if `\frac{a+b` /
  `\begin{matrix}` throws.

## 6. Primary failure modes
- An unhandled LaTeX edge case throws during judging → wrap every parse in a safe fallback.
- Combined UI feels cluttered → default to one clean reading column with progressive toggles.
- Agent drift: bloated inline CSS/JS or accidental Google Fonts/CDN links break `file://`
  → `verify:pack` gate.

## 7. Workflow rules from the kickoff prompt
- Plan first: propose folder layout, TS interfaces (`MathNode`, `PromptItem`,
  `PackDocument`) and `package.json` scripts (`dev`, `build`, `typecheck`, `test`,
  `verify:pack`); **wait for approval before writing code**.
- Then phase by phase. After each phase run `npm run typecheck && npm test`, summarize
  results and edge cases, and **pause for review and a git commit**.
