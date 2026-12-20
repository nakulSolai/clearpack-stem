# Testing evidence

Everything below was run on 2026-12-20 unless stated otherwise, on Windows 11 with Node.js 26.15.0. "Author" means a
test run by hand by Nakul Solai; everything else was run by script and is reproducible with the commands shown. Raw
outputs are in [docs/evidence/](evidence/).

## Results

| Test | Tool + version | Date | Result | Evidence |
|---|---|---|---|---|
| Unit, golden and property tests (parser, speech, Markdown, segmenter, PromptClear, glossary, renderer, compiler, scanner, step edits, meter, state, walker, server path safety) | `node --test` (Node 26.15.0) | 2026-12-20 | **306 / 306 pass** | `npm test` |
| Math parser fuzz | `node --test`, seeded | 2026-12-20 | 5,000 random LaTeX inputs: 0 throws, every tree valid | `src/core/fuzz.test.ts` |
| Whole-pipeline fuzz | `node --test`, seeded | 2026-12-20 | 800 random token soups (bullets, dates, emoji, `<script>`, broken LaTeX): 0 errors, every invariant kept | `src/core/robustness.test.ts` |
| Pack gate: size, offline scan, determinism, malformed and injection corpus | `npm run verify:pack` | 2026-12-20 | **PASS**: 4 packs, 0 scan errors; 27/27 corpus inputs compile, slowest 201–255 ms (limit 500 ms)¹ | `dist/packs/report.json` |
| Pack sizes (UTF-8, uncompressed) | `verify:pack` | 2026-12-20 | calculus 69,031 B · OER 60,402 B · physics 55,788 B · broken-math demo 25,868 B; viewer JS 8,967 B (< 10,000), CSS 7,340 B (< 8,000) | `npm run verify:pack` |
| Colour contrast, every theme (pack and Studio) | `src/core/contrast.test.ts` | 2026-12-20 | All text ≥ 7:1 (AAA) on the page and on the highlight; focus rings, borders and bars ≥ 3:1. Lowest pair: light-theme link on highlight 7.12:1 | `npm test` |
| PromptClear, blind, v1 | `npm run eval:prompt` | 2026-12-19 | held-out (1 prompt, 12 labels): precision 0.917, recall 0.917 | [PROMPT_EVAL.md](PROMPT_EVAL.md) |
| PromptClear, blind, v2 | `npm run eval:prompt` | 2026-12-20 | held-out-v2 (2 unseen prompts, 22 labels): precision **1.000**, recall **0.727**; 0 false positives | [PROMPT_EVAL.md](PROMPT_EVAL.md) |
| PromptClear v3 (post-hoc, not blind) | `npm run eval:prompt` | 2026-12-20 | in-sample 1.000 / 0.982; dev 1.000 / 1.000; held-out-v2 1.000 / 0.773 (after a bug fix found by the blind run) | [PROMPT_EVAL.md](PROMPT_EVAL.md) |
| Screen reader: pack (MathTree walk, checklist, jargon, settings) | NVDA + Google Chrome (author; versions not recorded) | 2026-12-20 | **Clean pass, no quirks reported** (author) | author's report; no Speech Viewer log saved |
| Wi-Fi off, `file://` | Chrome (author) | 2026-12-20 | **0 network requests, 0 console errors** (author) | author's report |
| Studio download button and file picker | Chrome (author) | 2026-12-20 | **Pass** (author) | author's report |
| Lighthouse, Studio | Lighthouse 12.8.2, Chrome 159 headless, desktop preset, `npm run serve:dist` | 2026-12-20 | Performance **100**, Accessibility **100**, Best Practices **100**; FCP 0.4 s, CLS 0 | [lighthouse-studio.json](evidence/lighthouse-studio.json) |
| Lighthouse, calculus pack | same | 2026-12-20 | Performance **100**, Accessibility **100**, Best Practices **100**; FCP 0.5 s, CLS 0 | [lighthouse-calculus-pack.json](evidence/lighthouse-calculus-pack.json) |
| Slow 3G load, calculus pack | Lighthouse 12.8.2 DevTools throttling: 400 ms RTT, 400 kbit/s down and up, no CPU slowdown | 2026-12-20 | **1 request** (69,091 B transferred); first paint 0.8 s; interactive 1.8 s | [slow3g-calculus-pack.json](evidence/slow3g-calculus-pack.json) |
| Slow 3G load, Studio | same | 2026-12-20 | 1 network request (137,075 B); first paint 3.0 s; interactive 3.2 s | [slow3g-studio.json](evidence/slow3g-studio.json) |
| Print (`@media print`) | Chrome 159 headless, DevTools Protocol `Emulation.setEmulatedMedia` | 2026-12-20 | Controls, links, tree outline and LaTeX source hidden; black on white; checklist and glossary kept | [pack-print.png](evidence/screens/pack-print.png) |
| Forced colours (Windows High Contrast) | same, `forced-colors: active` | 2026-12-20 | Focused math part and focus rings drawn with the system Highlight colour; breadcrumb visible | [pack-forced-colors.png](evidence/screens/pack-forced-colors.png) |
| Reduced motion | same, `prefers-reduced-motion: reduce` | 2026-12-20 | Smooth scrolling off (`scroll-behavior: auto`); no animations exist | [pack-reduced-motion.png](evidence/screens/pack-reduced-motion.png) |
| Studio dark theme | same, `prefers-color-scheme: dark` | 2026-12-20 | `#f0f0f0` on `#121212`; checked by eye | [studio-dark.png](evidence/screens/studio-dark.png) |
| Reflow: 320 CSS px (= 400% zoom) with 200% text, Equation 1 | same, 320 × 640 viewport, pack setting Text size 200% | 2026-12-20 | **Found and fixed**: wide inline formulas pushed the page 41 px sideways. Now page width = viewport width; a wide inline formula scrolls inside its own box. Regression test added | `src/core/contrast.test.ts` (reflow test) |
| Keyboard-only walkthrough (pack and Studio) | Claude browser pane (Chromium), real key presses | 2026-12-20 | MathTree walk, breadcrumb, Spotlight, jargon open/Escape focus return, checklist `#sN` / `#tN` jumps, one-step mode ends, Studio Tab order, checklist link inside the `srcdoc` preview | session notes (Phase 4A/4B) |
| Studio export = build output | browser pane | 2026-12-20 | Unedited Studio preview is byte-identical to `dist/packs/calculus_pset.html` (same FNV-1a hash, same length) | session notes (Phase 4B) |

¹ One full `npm run verify` run timed out three corpus inputs (589–1,295 ms) under transient CPU and disk contention
(OneDrive was syncing the newly written evidence files); no Lighthouse run was active at the time. Two immediate
`verify:pack` reruns passed at 201 ms and 255 ms, and the final `npm run verify` passed at 281 ms. The limit is a
regression guard, not a performance claim.

## Not tested

- **JAWS**, **VoiceOver** (macOS, iOS), **TalkBack**, **Narrator**, and Dragon or other voice control.
- **Firefox** and **Safari** (MathML drawing and every interaction were checked in Chrome / Chromium only).
- Phones and tablets on real hardware (only a 320 px emulated viewport).
- **Testing with disabled students** or any learners. No claim is made about learning outcomes.
- Real course pages, LMS exports and long documents beyond the 200,000-character limit.
- The Web Speech read-aloud voice output (the toggle is checked; actual voices vary by system).

## Reproduce

```sh
npm ci && npm run verify          # all tests + the pack gate
npm run eval:prompt -- --split all
npm run build && npm run serve:dist   # then point Lighthouse at http://localhost:4173/studio/ and /packs/calculus_pset.html
```
