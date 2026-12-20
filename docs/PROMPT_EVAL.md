# PromptClear evaluation

Three rule versions, all scored with `npm run eval:prompt` (unit: one sentence; guide: [LABELING.md](LABELING.md)).
Every run prints the sha256 prefix of `src/core/promptClear.ts`, so a result can be matched to the exact rules.

| version | fingerprint | held-out status |
|---|---|---|
| v1 (Phase 3, commit af41e4c) | `ebc8761f9be89653` | **scored blind, once**: the only clean out-of-sample number |
| v2 (robustness pass, commit d2bccf9) | `b8492e2c0b3c74c3` | **not blind** on `heldout_prompt` (built after seeing v1's two misses); **scored blind, once,** on split `held-out-v2` (2 new files, 22 labels) |
| v3 (range fix) | `2169e08da112b16c` | **not blind** on either held-out split: the fix came from the blind v2 run's findings |

---

## v1: frozen record

### Protocol

1. The three in-sample label files were written before any rule existed.
2. The rules were written from those labels and from general assignment language, then frozen (fingerprint above).
3. The held-out prompt and its labels, written by the project owner, were scored **once**, after the freeze.
   No rule was changed afterwards. The held-out file is excluded from the sample packs and from `npm test`.

**Disclosure.** The held-out prompt was pasted into the build conversation before the rules were written, so it was
visible to the AI assistant writing the rules. The rules were never run on it before the freeze and never edited
after it. Even so, this is a weaker guarantee than a prompt the rule writer never saw. A fresh held-out paragraph
would give a cleaner number.

### In-sample (3 files, 97 sentences): optimistic by construction

| category | labeled | predicted | TP | FP | FN | precision | recall |
|---|---:|---:|---:|---:|---:|---:|---:|
| action | 27 | 27 | 27 | 0 | 0 | 1.000 | 1.000 |
| constraint | 24 | 23 | 23 | 0 | 1 | 1.000 | 0.958 |
| deadline | 6 | 6 | 6 | 0 | 0 | 1.000 | 1.000 |
| all | 57 | 56 | 56 | 0 | 1 | 1.000 | 0.982 |

Misses:
- FN constraint, `calculus_pset.md` s6: "A rigorous solution names the rule or theorem being used and explains why its
  conditions hold…". A requirement phrased as a description, with no cue word.

### Held-out (1 file, 11 sentences, 12 labels)

| category | labeled | predicted | TP | FP | FN | precision | recall |
|---|---:|---:|---:|---:|---:|---:|---:|
| action | 4 | 4 | 4 | 0 | 0 | 1.000 | 1.000 |
| constraint | 6 | 7 | 6 | 1 | 0 | 0.857 | 1.000 |
| deadline | 2 | 1 | 1 | 0 | 1 | 1.000 | 0.500 |
| all | 12 | 12 | 11 | 1 | 1 | 0.917 | 0.917 |

Misses (eval ids; the heading is s1, so s2 is the owner's S1):
- FP constraint, s2 (owner's S1): "Donald Knuth created TeX in 1978 … rather than manual spacing." The prohibition cue
  "rather than" fired inside historical description. Constraint cues have no "is this about the reader's work"
  gate, unlike deadlines.
- FN deadline, s8 (owner's S7): "… no files will be graded once Saturday at 5:00 p.m. passes." "once" is not an
  anchor word, and "after the cutoff" names no time, so the anchor gate rejected the sentence. The constraint
  (late penalty) was found.

Deadline phrases (not scored): s7 labeled "before Thursday at 11:59 p.m.", predicted "before Thursday at 11:59 p.m.".
s8 labeled "once Saturday at 5:00 p.m. passes", predicted nothing.

### Reading the v1 numbers

- Twelve held-out labels is a very small sample: one miss moves a category's score by up to 50 points. Treat these as
  a sanity check, not a measured accuracy.
- Both held-out misses point at real gaps in the rule design: descriptive prose can trigger constraint cues, and
  deadline anchors beyond the fixed list ("once … passes", "after the cutoff") are missed. Fixing them now would
  tune on the held-out set. Any fix needs a new held-out paragraph to score it honestly.
- Every checklist item links to its source sentence, so a reader can check each claim against the text.

---

## v2: robustness pass (same day)

**Why.** An audit with realistic, messy input (text pasted from Word, PDFs and course websites) found failure
classes v1 never saw in its three clean samples. Pasted `•` bullets and "(a) (b)" items merged into one sentence.
Zero-width spaces, curly apostrophes and PDF ligatures hid words. Passive, heading and "on Friday" deadlines were
missed, and so were dates such as "Dec 20" and "11:59 PM ET". Descriptive prose ("lenses rather than mirrors") read as
rules. The glossary defined "word limit", "time period" and "public domain" with calculus and pendulum meanings.

**Method.** An edge-case sample (`src/samples/dev_edge_cases.md`, split `dev`, 25 sentences) was labeled *before* any
rule change. It was scored on the unchanged v1 code for a baseline, then the fixes were made class by class, not
word by word:
- text cleanup at the single entry point (`normalizeSource`): invisible characters removed, ligatures expanded;
- bullet glyphs start list items; "(b)" after a period starts a sentence; "Eq. (3)" and "et al." do not end one;
- strong vs weak constraint cues: "must" and "not permitted" always count, while "rather than", "no", "sources", "%" and
  counts count only in a sentence about the reader's work (it addresses the reader, states a rule, or names
  something handed in);
- optional and extra-credit sentences are never actions or deadlines;
- phrasal ("Be sure to…") and passive ("must be submitted") instructions are actions;
- wider timing language (month abbreviations, day-month order, years, 24-hour times, time zones, "on"/"at", "before
  class", "the start of lecture", "end of day"), a past-time guard ("Last Friday at 2 p.m."), and deadlines in
  "Due …" headings;
- glossary sense guards: `notAfter` words ("word limit") and `needsContext` terms, which are only defined when the
  document contains math or another unambiguous term of the same field.

| split | sentences | v1 precision / recall (all) | v2 precision / recall (all) | note |
|---|---:|---:|---:|---|
| in-sample | 97 | 1.000 / 0.982 | 1.000 / 0.982 | no regression; the same single miss (calculus s6) |
| dev (edge cases) | 25 | 0.563 / 0.450 | 1.000 / 1.000 | v1 also merged 2 labeled sentence pairs; v2 merges none |
| held-out | 11 | **0.917 / 0.917 (blind)** | 1.000 / 1.000 (post-hoc) | v2's number is *not* an out-of-sample score |

v1 on the dev set, per category: action 1/7 found, constraint 8/8 found with 7 false positives, deadline 0/5 found.

**What these numbers mean.** The dev and post-hoc held-out scores show the fixes work on the phrasing they target.
They are not an accuracy estimate: v2 was developed against both. A clean v2 number needs a new held-out paragraph
that the rules have never seen.

**Known limits after v2.**
- A requirement written as a description with no cue word is missed (calculus s6).
- A sentence that *describes* a rule-like behaviour can still read as one: `broken_math.md` s3 ("…should appear as its
  original source text…") is flagged as a constraint.
- Task verbs come from a fixed list (about 150 verbs); an imperative with an unlisted verb is missed. The list grew
  during this pass ("push", "commit", "finish", "balance"…), which is exactly how this failure shows up.
- The glossary's domain check is document-wide: a pasted essay that also contains one equation will define "period" in
  its physics sense.

### Held-out v2 (truly blind, 2 unseen files)

**Provenance.** Per the project owner, both prompts and their labels were drafted in a separate Gemini session. They
reached this project on 2026-12-20, *after* the v2 rules were committed and pushed (commit d2bccf9). Unlike the v1
held-out prompt, they were never visible to the AI assistant while any rule was written. The labels were transcribed
verbatim into `src/samples/heldout_v2_circuits.labels.json` and `heldout_v2_datalab.labels.json` (split `held-out-v2`).

**Protocol.**
1. Before the run, the five rule files hashed (sha256 prefix, LF-normalized) to: `promptClear.ts` **`b8492e2c0b3c74c3`**,
   `lexicon.ts` `d03f4a10905753c0`, `segment.ts` `d50a246de22d663d`, `markdown.ts` `d31f36206eb62b74`, `text.ts`
   `ce48cf90ff877407`, all identical to commit d2bccf9 (`git diff` empty).
2. A dry alignment check ran segmentation and label matching only, with no categories shown: 11/11 and 10/10
   sentences, 0 merges.
3. One scored run: `npm run eval:prompt -- --split held-out-v2`. Nothing was changed afterwards; the same five hashes
   were checked again before this record was committed.
4. Both files are excluded from the demo packs, `verify:pack` and `npm test` (`scripts/packs.ts` skips `heldout_*`,
   and a test pins that).

| category | labeled | predicted | TP | FP | FN | precision | recall |
|---|---:|---:|---:|---:|---:|---:|---:|
| action | 10 | 8 | 8 | 0 | 2 | 1.000 | 0.800 |
| constraint | 10 | 6 | 6 | 0 | 4 | 1.000 | 0.600 |
| deadline | 2 | 2 | 2 | 0 | 0 | 1.000 | 1.000 |
| all | 22 | 16 | 16 | 0 | 6 | 1.000 | 0.727 |

Misses (eval ids; each file's heading is s1, so sN is the owner's S(N−1)):
- FN constraint, `heldout_v2_circuits.md` s3 (S2): "Use the transfer magnitude below to compute the attenuation at five
  frequencies between 100 Hz and 10 kHz, and plot your results on a logarithmic frequency axis." **A bug:** the range
  cue `between N … and N` accepts only a one-digit upper bound, so "and 10 kHz" (and "between 2 and 15 pages") never
  match. "Five frequencies" and "logarithmic axis" have no cue.
- FN constraint, circuits s4 (S3): "Measure the capacitor voltage across three full cycles and record the oscillation
  period in milliseconds." Counts cover listed nouns only (words, pages, minutes…), not "cycles". A required unit
  ("in milliseconds") has no cue.
- FN action, circuits s6 (S5): "Export your raw oscilloscope table as a single CSV file and attach it alongside your
  report." "Export" is not in the verb list. "Attach" is, but imperatives are recognized only at the start of a
  sentence.
- FN constraint, circuits s6 (S5): same sentence. Format cues cover PDF and DOCX, not CSV or "a single … file".
- FN action, circuits s9 (S8): "Work with your assigned lab partner on bench measurements, but write your own error
  discussion independently." "Work" is not a listed verb, and "write" follows "but" mid-sentence. The constraint was
  found.
- FN constraint, `heldout_v2_datalab.md` s5 (S4): "Start by cleaning missing survey codes in Python or R, and document
  every dropped row in an appendix." Tool restrictions ("in Python or R") and placement ("in an appendix") have no
  cue. The action was found.

**What held.** No false positives: all ten unlabeled lines stayed silent. Six of them were written as distractors: a
year with "last Monday's lecture", "5 percent manufacturing tolerance", optional extra credit with a weekday and a
time range, "the post-war period between 1950 and 1970", "Nearly 40 percent of respondents" and "Remember that…".
"Submissions will not be graded on visual flair, though illegible tables lose 5%…" was correctly a constraint and
not a deadline. One caveat: the range bug above also kept "between 1950 and 1970" from matching, so it is untested
whether the work-context gate alone would have silenced that sentence.

**Deadline phrases** (not scored): both reproduced exactly.
- circuits s8: labeled "by Tuesday, Dec 22 at 23:59 · after Dec 24 at 5:00 p.m.", predicted the same.
- datalab s9: labeled "on Friday before class · by end of day", predicted the same.

**Glossary and math checks** (not scored).
- `heldout_v2_datalab.md` (no math): terms defined are cite, APA style, evaluate. "Period" ("the post-war period"),
  "limit" ("the 600-word limit") and "domain" ("every public domain dataset") were all suppressed. "Evaluate" comes
  from the footer's "blind evaluation" (an inflection match; the judging sense fits).
- `heldout_v2_circuits.md`: empirical, derive, period, error analysis, evaluate. Here "period" is "the oscillation
  period" in a document with math, so the physics definition is the right one.
- Math warnings: 0 in circuits (the `H(\omega)` display and the inline `\tau = R C` both parse) and 0 in datalab.

**Reading the blind v2 numbers.**
- Precision stayed at 1.000 on unseen text, so the v2 gates (strong vs weak cues, optional sentences, past times)
  generalized beyond the text they were built on. Recall is the weak side, 0.727 overall and 0.600 for constraints:
  requirements phrased as specifications (units, counts of unlisted nouns, file types beyond PDF and DOCX, tool
  restrictions) have no cue. Two actions were lost to unlisted first verbs.
- 22 labels is still small. With ten labels in a category, one miss moves its recall by 10 points.
- v1's blind 0.917 / 0.917 and v2's blind 1.000 / 0.727 come from different texts, so they do not compare the two
  rule versions like for like.
- **Found defect, deliberately not fixed:** in `con-quantity`, the range's upper bound is `and \d` followed by a word
  boundary; it should accept `and \d[\d,.]*`. Fixing it changes the frozen rules, so it would be v3, and v3 would need
  new unseen text for an honest score. (Fixed afterwards in v3; see below. This v2 record is unchanged.)

---

## v3: range fix (same day)

**Change.** One shared number pattern, `NUM` = a digit, then optionally more digits, commas or points ending on a
digit ("7", "15", "1,200", "2.5"). `con-quantity` now uses it for both ends of "between X and Y" and for the `≤`/`≥`
bound. Before, the range's upper bound took one digit only, so "between 2 and 15 pages" was never a constraint. The
`≤`/`≥` cue had the same flaw, but there it only cut short the evidence text ("≤ 3" for "≤ 300"); classification was
unaffected. A scan of every other digit pattern in the rules found no other case. No other rule changed.

**Tests.** A new regression test, in general language rather than the held-out text: multi-digit, comma and decimal
ranges, a range ending a sentence (the final period is not captured), the whole number in the `≤` cue, and two
descriptive ranges ("Census methods changed a great deal between 1950 and 1970.") that must stay silent.

| split | v2 precision / recall (all) | v3 precision / recall (all) | note |
|---|---:|---:|---|
| in-sample (97 sentences) | 1.000 / 0.982 | 1.000 / 0.982 | unchanged; the demo packs' checklist counts are identical |
| dev (25) | 1.000 / 1.000 | 1.000 / 1.000 | unchanged |
| held-out (11) | 1.000 / 1.000 (post-hoc) | 1.000 / 1.000 (post-hoc) | unchanged |
| held-out-v2 (21) | **1.000 / 0.727 (blind)** | 1.000 / 0.773 (post-hoc) | constraint recall 0.600 → 0.700: circuits S2 is now found |

**What this means.** The blind number for held-out-v2 is still v2's 1.000 / 0.727. v3's 0.773 measures one bug fix on
text that exposed the bug, so it is not an accuracy estimate. One post-hoc observation answers the caveat above: under
v3, "the post-war period between 1950 and 1970" (datalab S1) now matches the range cue, and the work-context gate
still keeps the sentence silent. The five remaining held-out-v2 misses are the specification-style constraints and
unlisted verbs described in the blind record. Scoring v3 honestly needs new unseen text.
