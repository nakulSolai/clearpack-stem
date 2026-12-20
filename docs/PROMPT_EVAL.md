# PromptClear evaluation (frozen record)

Run on 2026-12-19 with `npm run eval:prompt`. Rules: `src/core/promptClear.ts`, sha256 prefix **`ebc8761f9be89653`**
(printed on every run; the committed file matches it). Unit: one sentence. Labeling guide: [LABELING.md](LABELING.md).

## Protocol

1. The three in-sample label files were written before any rule existed.
2. The rules were written from those labels and from general assignment language, then frozen (fingerprint above).
3. The held-out prompt and its labels, written by the project owner, were scored **once**, after the freeze.
   No rule was changed afterwards. The held-out file is excluded from the sample packs and from `npm test`.

**Disclosure.** The held-out prompt was pasted into the build conversation before the rules were written, so it was
visible to the AI assistant writing the rules. The rules were never run on it before the freeze and never edited
after it. Even so, this is a weaker guarantee than a prompt the rule writer never saw. A fresh held-out paragraph
would give a cleaner number.

## In-sample (3 files, 97 sentences): optimistic by construction

| category | labeled | predicted | TP | FP | FN | precision | recall |
|---|---:|---:|---:|---:|---:|---:|---:|
| action | 27 | 27 | 27 | 0 | 0 | 1.000 | 1.000 |
| constraint | 24 | 23 | 23 | 0 | 1 | 1.000 | 0.958 |
| deadline | 6 | 6 | 6 | 0 | 0 | 1.000 | 1.000 |
| all | 57 | 56 | 56 | 0 | 1 | 1.000 | 0.982 |

Misses:
- FN constraint, `calculus_pset.md` s6: "A rigorous solution names the rule or theorem being used and explains why its
  conditions hold…". A requirement phrased as a description, with no cue word.

## Held-out (1 file, 11 sentences, 12 labels)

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

## Reading these numbers

- Twelve held-out labels is a very small sample: one miss moves a category's score by up to 50 points. Treat these as
  a sanity check, not a measured accuracy.
- Both held-out misses point at real gaps in the rule design: descriptive prose can trigger constraint cues, and
  deadline anchors beyond the fixed list ("once … passes", "after the cutoff") are missed. Fixing them now would
  tune on the held-out set. Any fix needs a new held-out paragraph to score it honestly.
- Every checklist item links to its source sentence, so a reader can check each claim against the text.
