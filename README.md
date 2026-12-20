# ClearPack STEM

**Live Studio:** https://nakulsolai.github.io/clearpack-stem/ · **Sample pack:**
https://nakulsolai.github.io/clearpack-stem/packs/calculus_pset.html · MIT licensed

**One barrier:** online STEM assignments trap their math, their requirements and their jargon inside heavy,
screen-reader-hostile pages. ClearPack STEM turns an assignment written in Markdown with LaTeX math into **one small
HTML file (under 100 KB) that works offline**, with:

- **MathTree**: every display equation has a keyboard-explorable reading. Step into the numerator, out of the square
  root, across to the denominator, one part at a time, instead of hearing one long flattened line.
- **PromptClear**: a checklist of what to do (Do), the rules your work must follow (Rule) and when it is due (Due),
  each linked both ways to the sentence it came from, with a "One step at a time" mode.
- **A glossary**: the first use of each academic or STEM term opens a plain-language definition (Escape closes it),
  and every term is also listed at the end.
- **Reading settings**: theme (including high contrast), text size, line spacing, reduced motion, Spotlight Mode for
  math, and optional read-aloud. Self-check cards (`:::check … :::`) for active recall.

Everything runs in the browser: no server, no account, no uploads, no network requests.

## Try it in 30 seconds

1. Open the **Studio**: https://nakulsolai.github.io/clearpack-stem/ (one HTML file; it also works saved to disk).
2. Press a sample button (or paste your own Markdown with `$LaTeX$`), look over the checklist, then press
   **Download study pack**.
3. **Double-click the downloaded `clearpack-*.html`**: it opens in your browser and works with Wi-Fi off. Press Tab
   until you reach an equation's reading, then use the arrow keys.

Ready-made packs: [calculus problem set](https://nakulsolai.github.io/clearpack-stem/packs/calculus_pset.html) ·
[physics lab](https://nakulsolai.github.io/clearpack-stem/packs/physics_lab.html) ·
[textbook section with self-checks](https://nakulsolai.github.io/clearpack-stem/packs/oer_chapter.html) ·
[broken-math demo](https://nakulsolai.github.io/clearpack-stem/packs/broken_math.html)

**Size:** the calculus problem set, with 6 explorable equations, a 16-step checklist and 28 glossary terms, is one
69 KB file; on a throttled Slow 3G connection it is one request with first paint in 0.8 s. Lighthouse scores it 100
for performance, accessibility and best practices ([docs/TESTING.md](docs/TESTING.md)).

## MathTree keyboard map

| Key | What it does |
|---|---|
| Tab | Reach an equation's reading (one stop per equation) |
| Down arrow | Go into a part (returns to the part you last visited) |
| Up arrow | Step back out to the larger part |
| Left / Right arrow | Previous / next part at the same level |
| Home | Back to the whole equation |
| End | Last part at this level |
| Enter or Space | Hear where you are ("Path: fraction, numerator, square root.") |
| Escape | Back to the whole equation; closes an open definition elsewhere |

Each part is spoken with its role ("numerator: …", "exponent: …"). The visual equation highlights the part you are
on, and a breadcrumb shows the path.

## Build it yourself

Requires **Node.js 26 or newer** (developed on 26.15.0; TypeScript runs natively, no compile step). Zero runtime
dependencies; the only dev dependencies are TypeScript, esbuild and Node's type definitions.

```sh
npm ci                 # install the three dev dependencies
npm run verify         # typecheck, all tests, and the pack gate (size, offline scan, malformed-input corpus)
npm run build          # dist/packs/*.html and the single-file Studio, dist/studio/index.html
npm run serve:dist     # serve dist/ on http://localhost:4173 (for Lighthouse); /favicon.ico answers 204
npm run eval:prompt    # PromptClear precision and recall against hand labels (see docs/PROMPT_EVAL.md)
```

`npm run verify` fails if any sample pack reaches 100 KB, if the viewer script or styles go over their 10 KB and 8 KB
budgets, if a pack references anything outside itself, or if malformed LaTeX makes the compiler throw.

## How it works

`src/core/` is pure TypeScript (no DOM): a Markdown subset parser, a LaTeX parser that builds the math tree and its
spoken readings, PromptClear's deterministic rules, the glossary, and a compiler that writes the single HTML file with
a hash-pinned Content Security Policy. `src/viewer/` is the small script and stylesheet inlined into every pack.
`src/studio/` is the authoring page. The design and its trade-offs are in [docs/PLAN.md](docs/PLAN.md); PromptClear's
measured accuracy, including blind held-out results and every miss, is in [docs/PROMPT_EVAL.md](docs/PROMPT_EVAL.md).

## Honest limits

- PromptClear uses fixed rules, not a language model. On text it had never seen it made no false alarms but missed
  some requirements (recall 0.73 on the blind set); every checklist step links to its sentence so misses are visible,
  and the Studio lets you fix the checklist before you download.
- The LaTeX parser covers a teaching subset (fractions, roots, powers, sums, integrals, limits, functions, Greek
  letters, accents). Anything else is shown exactly as typed with a plain-language warning; it never breaks the pack.
- All sample assignments are synthetic. No student data is used anywhere.

More: [docs/TESTING.md](docs/TESTING.md) (evidence and the "Not tested" list), [docs/LIMITATIONS.md](docs/LIMITATIONS.md),
[docs/CREDITS.md](docs/CREDITS.md) (AI assistance and tools, disclosed in full).

Built for AccessED Hacks 2026 by Nakul Solai, with AI assistance (Google Gemini for planning; Anthropic Claude Code
for implementation). Released under the [MIT License](LICENSE).
