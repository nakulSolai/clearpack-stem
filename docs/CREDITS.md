# Credits and disclosure

ClearPack STEM was built by **Nakul Solai** (solo entrant) for AccessED Hacks 2026, from 2026-12-18 to 2026-12-20.

## AI assistance (disclosed in full)

- **Google Gemini**: ideation and planning. The three starting ideas (MathTree, the sub-200 KB study pack,
  PromptClear), the decision to combine them, the architecture and schedule (summarized in
  [CHAT_CONTEXT.md](CHAT_CONTEXT.md)), and the drafting of the two blind held-out-v2 prompts and their labels, written in a
  separate Gemini session and first shown to the build after the v2 rules were frozen ([PROMPT_EVAL.md](PROMPT_EVAL.md)).
- **Anthropic Claude Code (Claude Opus 5.5)**: implementation of all code (parser, speech, PromptClear rules, compiler,
  viewer, Studio, build and verification scripts), the synthetic samples, the 75 glossary definitions, the tests and
  evaluation tooling, and drafts of the documentation, under the author's direction and review, phase by phase.
- The author made the product decisions, wrote or approved every requirement, supplied the held-out prompts, ran the
  NVDA screen reader test, the Wi-Fi-off run and the download and file-picker checks, and measured the course-page
  baseline.

## Software

- **Runtime dependencies: none.** Every study pack and the Studio are single HTML files with one inline script and one
  inline style written for this project; no libraries, fonts, CDNs or network requests.
- **Development-only packages** (not shipped): `typescript` 7.1.2 (type checking), `esbuild` 0.28.2 (minifying the
  inlined script and styles), `@types/node` 26.6.12 (types for build scripts and tests). Node.js 26.15.0 runs the
  TypeScript sources directly.
- **Testing tools**: Node's built-in test runner, NVDA with Google Chrome (screen reader run), Chrome DevTools, and
  Lighthouse (run once from npm for the evidence in [TESTING.md](TESTING.md); not a project dependency).

## Content and data

- **No pre-existing code.** Everything in this repository was written during the event.
- **All sample assignments are synthetic and original** (`src/samples/`), written for this project. They contain no
  real student records, grades, course content or copyrighted text. Names in them are invented.
- The glossary definitions are original plain-language wording (25 words or fewer each).
- The course-page size used for the before-and-after byte comparison was measured by the author in Chrome DevTools;
  only its size is used, no content.

## License

MIT, see [LICENSE](../LICENSE).
