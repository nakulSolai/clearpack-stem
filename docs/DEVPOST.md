# Devpost submission (copy and paste)

## Project name

ClearPack STEM

## One-line pitch

Turn a dense STEM assignment into one offline study file under 100 KB, with equations you can explore part by part
using the keyboard, a checklist of what to do and when, and plain-language help for the jargon.

## Team

Nakul Solai (solo).

## Try it out

- **Studio (live, no install):** https://nakulsolai.github.io/clearpack-stem/
- **A finished study pack:** https://nakulsolai.github.io/clearpack-stem/packs/calculus_pset.html
  (also [physics lab](https://nakulsolai.github.io/clearpack-stem/packs/physics_lab.html),
  [textbook section with self-checks](https://nakulsolai.github.io/clearpack-stem/packs/oer_chapter.html),
  [broken-math demo](https://nakulsolai.github.io/clearpack-stem/packs/broken_math.html))
- **Source code (MIT):** https://github.com/nakulSolai/clearpack-stem
- **Offline:** save any pack (Ctrl+S) or press "Download study pack" in the Studio, turn Wi-Fi off and double-click the
  file. It needs no network at all.
- **Setup to rebuild:** Node.js 26 or newer, then `npm ci` and `npm run verify` (all tests plus the size and offline
  gate) and `npm run build`. Details in the README.

---

## Learning Story

### Problem

A STEM assignment online is three barriers stacked together. The math is either an image or markup that a screen
reader flattens into one breathless line, so "where does the fraction end?" has no answer. The requirements (what
to hand in, in what format, by when) are buried mid-paragraph among course logistics. And the academic phrasing
("synthesize", "propagated uncertainty") assumes vocabulary not every student has. All of it arrives inside course
pages that can weigh megabytes and need a steady connection.

### Intended Users

Students who read STEM assignments with a screen reader or magnification, students with ADHD or other attention and
working-memory differences who lose requirements inside dense prose, students learning the academic register in a
second language, and anyone on a slow or intermittent connection. The Studio is for the instructor, TA or student who
prepares the file.

### Solution

ClearPack STEM compiles Markdown with LaTeX math into **one self-contained HTML file** (the sample packs are 26–69 KB)
that works offline with zero network requests:

- **MathTree.** Every display equation has a keyboard tree: Down goes into a part, Up comes back out, Left and Right
  move between parts, Enter says where you are. Each part is spoken with its role ("numerator: …", "exponent: …"), the
  drawn equation highlights the part you are on, a breadcrumb shows the path, and Spotlight Mode dims the rest.
- **PromptClear.** A checklist of what to do (**Do**), the rules the work must follow (**Rule**) and when it is due
  (**Due**, quoted verbatim), each linked to its sentence and back, with a "One step at a time" mode and saved progress.
  It is deterministic: fixed rules, no AI service, no API key.
- **Jargon help.** The first use of 75 academic and STEM terms opens a plain-language definition right below the line
  (Escape closes it); a glossary lists them all.
- **Reading settings.** Themes including high contrast, text size up to 200%, line spacing, reduced motion and optional
  read-aloud; self-check cards for active recall; clean printing.
- **The Studio** (one HTML file, also offline) loads a sample or your own text, shows warnings that jump to the line,
  lets you correct the checklist (untick a false step, reword, add your own) before download, compares how an equation
  is read before and after, and shows a measured byte table.

### Tools

TypeScript (strict, run directly by Node.js 26), native MathML for the drawing, esbuild for minifying the inlined
script and styles, and Node's built-in test runner. No runtime libraries at all. Testing: NVDA with Chrome, Lighthouse,
Chrome DevTools. AI assistance: Google Gemini for ideation and planning and for drafting the blind test prompts;
Anthropic Claude Code (Claude Opus 5.5) for implementation, tests and documentation drafts, under my direction and
review (full disclosure in docs/CREDITS.md).

### Challenges

- **Speaking math without speaking it twice.** Screen readers read MathML differently, so the drawing is hidden from
  them and a keyboard tree carries the meaning. Each key press either moves focus (the screen reader speaks) or posts
  one message (for example "Last part."), never both.
- **Being honest about PromptClear.** I froze the rules and scored them once on prompts the rules had never seen. The
  first blind test caught real gaps; after a robustness pass, a second blind test on two new prompts scored precision
  1.000 and recall 0.727. Every miss is listed, including a bug the blind test found (ranges like "between 2 and 15
  pages" were ignored), and the Studio lets the author fix the checklist before download.
- **A strict offline budget.** One file, under 100 KB, with a Content Security Policy that only allows its own inline
  script and style by hash. The Studio's preview runs the exact exported bytes in a sandboxed `srcdoc` frame, which
  inherits the Studio's security policy, so the Studio has to allow the pack's script hash too.
- **Small accessibility bugs only real testing found:** one-step mode renumbered the visible step as "1.", a breadcrumb
  repeated "Equation", and at 320 px with 200% text an inline formula pushed the whole page sideways. Each is fixed
  with a regression test.

### What I Learned

Structure is the accessibility feature: once the math is a tree and the assignment is a list of linked steps, keyboard
access, screen reader speech, printing and offline use mostly follow. I also learned to measure before claiming: a
blind held-out test, a contrast test that reads the real stylesheet, a byte gate that fails the build, and a
"Not tested" list (JAWS, VoiceOver, Firefox, Safari, testing with disabled students) are worth more than adjectives.

### Concrete Before-and-After Example

**1. The quadratic formula,** `x = \frac{-b + \sqrt{b^2 - 4ac}}{2a}`.

- *Before (a flat, one-line reading, illustrative):* "x equals minus b plus square root b squared minus 4 a c over
  2 a". Does the square root cover the "4 a c"? Is only "minus b" over "2 a"? The listener has to hold the whole line
  and guess.
- *After (ClearPack MathTree):* the equation reads "x equals fraction, numerator: negative b plus square root of b
  squared minus 4 a c, end root; denominator: 2 a; end fraction". Then the student walks it with the arrow keys:
  Down to "x", Right to "equals", Right to the fraction, Down to "numerator: negative b plus square root …", Down to
  "negative b", Right to "plus", Right to "square root of b squared minus 4 a c, end root", and Enter answers
  "Path: equation, fraction, numerator, square root." On screen that part is highlighted and the breadcrumb reads
  "Equation 1 › Fraction › Numerator › Square root". 21 parts, explored at the student's own pace.

**2. Logistics buried in prose.** The sample problem set hides its rules mid-paragraph:

> As with earlier sets, the logistics matter almost as much as the mathematics, even if this part looks routine.
> Combine your solutions into a single PDF and upload it to the course portal by Friday at 11:59 p.m., since files
> sent by email cannot be graded. Show all work, including algebra you would normally do in your head, because an
> answer without supporting steps earns at most one point per part. Calculators are not permitted on Problem 3 … The
> whole submission may not exceed six pages … Late submissions lose 10 percent of the available credit for each day
> they are late, and no work is accepted after Monday at 9:00 a.m.

ClearPack turns it into checklist rows, each linked to its sentence:

1. **Do: Rule:** Combine your solutions into a single PDF and upload it to the course portal by Friday at 11:59 p.m.,
   since files sent by email cannot be graded. **Due:** by Friday at 11:59 p.m.
2. **Do: Rule:** Show all work, including algebra you would normally do in your head …
3. **Rule:** Calculators are not permitted on Problem 3 …
4. **Rule:** The whole submission may not exceed six pages …
5. **Rule:** Late submissions lose 10 percent … **Due:** after Monday at 9:00 a.m.

The words "logistics" and "course portal" open short definitions in place.

**Size:** that whole problem set, with 6 explorable equations, a 16-step checklist and 28 glossary terms, is one
69 KB file. On a throttled Slow 3G connection it is one request, first paint 0.8 s, interactive 1.8 s.

---

## Screenshots (in this order)

1. **Studio overview.** Caption: "The ClearPack Studio: paste an assignment, check the checklist, download one offline
   file." Alt text: "ClearPack STEM Studio with sample buttons, a Markdown editor on the left and a live preview of the
   study pack on the right, with a Download study pack (68.9 KB) button."
2. **MathTree in action.** Caption: "Exploring the quadratic formula with the arrow keys: the focused part is
   highlighted and the breadcrumb shows the path." Alt text: "The quadratic formula with its square root highlighted,
   the caption reading Equation 1, Fraction, Numerator, Square root, and the keyboard reading outline below it."
3. **Before and after.** Caption: "Before: one flat line. After: a reading with structure you can step through."
   Alt text: "The Studio comparison panel: a flat reading of the quadratic formula next to the ClearPack reading and
   the count of 21 explorable parts."
4. **The checklist.** Caption: "Requirements pulled out of the prose as Do, Rule and Due, each linked to its
   sentence." Alt text: "A checklist with checkboxes, bold Do and Rule labels, a Due line reading by Friday at 11:59
   p.m., and Show in text links."
5. **Jargon help.** Caption: "Unfamiliar terms open a plain-language definition right where you are reading."
   Alt text: "The word logistics expanded into a highlighted definition box: the practical details of an assignment."
6. **Size and offline check.** Caption: "Every byte measured from the exact file you download: 69 KB, 0 external
   references." Alt text: "A table of pack parts (content, reading tools, styles, page shell) with bytes and percent of
   the 100 KB target, and the line Static check: 0 external references."
7. **High contrast and print.** Caption: "High contrast theme and a clean printout, from the same single file."
   Alt text: "The study pack in yellow-on-black high contrast next to its print view in black on white."

## Limitations (short)

PromptClear uses fixed rules and misses some requirements (blind recall 0.727; every miss is listed). LaTeX support is
a teaching subset; anything else shows as typed with a warning. English only. Tested with NVDA + Chrome only; not with
JAWS, VoiceOver, Firefox or Safari, and not with students. Full list: docs/LIMITATIONS.md.
