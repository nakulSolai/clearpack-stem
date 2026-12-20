# PromptClear evaluation

Two rule versions, both scored with `npm run eval:prompt` (unit: one sentence; guide: [LABELING.md](LABELING.md)).
Every run prints the sha256 prefix of `src/core/promptClear.ts`, so a result can be matched to the exact rules.

| version | fingerprint | held-out status |
|---|---|---|
| v1 (Phase 3, commit af41e4c) | `ebc8761f9be89653` | **scored blind, once**: the only clean out-of-sample number |
| v2 (robustness pass) | `b8492e2c0b3c74c3` | **not blind**: v2 was built after seeing v1's two held-out misses |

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
