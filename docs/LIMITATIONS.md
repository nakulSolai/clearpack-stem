# Limitations

What ClearPack STEM does not do, or has not been shown to do. Measured numbers come from
[PROMPT_EVAL.md](PROMPT_EVAL.md) and [TESTING.md](TESTING.md).

## Math (MathTree)

- **A LaTeX teaching subset.** Supported: `\frac`, `\sqrt` (with index), `^`, `_`, `\sum`, `\prod`, `\int`, `\lim`,
  parentheses and brackets, `+ - \pm \cdot \times =` and relations such as `\le \ne`, numbers, letters, Greek letters,
  `\sin … \ln \log \exp`, `\text`, and accents (`\vec \bar \hat \tilde \dot`). Not supported: matrices and other
  `\begin…\end` environments, `\newcommand`, aligned multi-line equations, `\left…\right` sizing, chemistry notation.
  Unsupported input never breaks a pack: the part is shown exactly as typed with a plain-language warning, and the
  rest of the equation stays explorable where possible.
- **Display math only is explorable.** `$$…$$` equations get the keyboard tree. Inline `$…$` math is drawn with MathML
  and read once as a whole (no tab stop per inline expression, by design, to keep reading flow).
- The visual is native MathML, so its look depends on the browser's MathML support (good in current Chrome and Edge;
  Firefox and Safari not tested here). The spoken reading never depends on MathML: it comes from ClearPack's own text.

## Checklist (PromptClear)

- **Fixed rules, not a language model.** About 150 task verbs, fixed cue lists for rules and deadlines, and a sentence
  as the unit. It can miss requirements phrased as specifications and imperatives with unlisted verbs.
- **Blind result on text it had never seen** (held-out v2, 2 prompts, 22 labels, rules v2): precision 1.000, recall
  0.727 (action 0.800, constraint 0.600, deadline 1.000). The exact misses:
  1. a range "between 100 Hz and 10 kHz" (a bug, fixed afterwards in v3; v3's score on that set is post-hoc);
  2. "three full cycles … in milliseconds" (counts of unlisted nouns, required units);
  3. "Export … as a single CSV file" (unlisted verb "export"; CSV not a known format);
  4. the same sentence's constraint;
  5. "Work with your assigned lab partner … but write your own …" (unlisted verb "work"; the second imperative is
     mid-sentence);
  6. "in Python or R … in an appendix" (tool and placement requirements have no cue).
- Small samples: 12 + 22 blind labels. Treat these as a sanity check, not a measured accuracy.
- Every checklist step links to its source sentence, so a miss or a false step is visible, and the Studio lets the
  author untick, reword or add steps before downloading.
- No date arithmetic: deadlines are shown verbatim ("by Friday at 11:59 p.m."), never converted to calendar dates.

## Glossary

- 75 hand-written terms (academic, writing, math, physics, lab). Terms outside the list are not defined.
- Some words are ambiguous ("period", "limit", "domain"). They are defined only when the document shows their field
  (it contains math, or another term of that field), and never after blocking words ("word limit", "public domain").
  A humanities text that also contains one equation can still get a math definition for "period".

## Input and scope

- Input is Markdown with LaTeX math, pasted or loaded from a `.md` / `.txt` file. **No live URL scraping and no PDF or
  Word import** (browser security rules block fetching course pages, and PDF parsing is out of scope).
- **English only**: the segmenter, PromptClear's rules, the speech text and the glossary are English.
- Input over 200,000 characters is cut off with a visible warning.
- The checklist's saved progress lives in the browser's local storage for that file; it is not synced anywhere.
- Read-aloud uses the browser's Web Speech voice, off by default. Some browsers' voices are network voices; with the
  default local voices on Windows nothing leaves the machine.

## Testing

- Screen readers: tested with **NVDA + Chrome only** (by the author). JAWS, VoiceOver (macOS and iOS), TalkBack and
  Narrator were not tested.
- Browsers: Chrome (and Chromium-based) only. Firefox and Safari were not tested.
- **No testing with disabled students** or other learners. Nothing here claims a learning outcome; the claims are about
  what the pack does (size, offline behaviour, keyboard and screen reader access).
- All sample assignments are synthetic and original; ClearPack has not been tried on real course pages or LMS exports.
