# PromptClear labeling guide

Hand labels live next to each sample as `src/samples/<name>.labels.json`. They are the ground truth for
`npm run eval:prompt`. The three in-sample label files were written **before any PromptClear rule existed**.
The held-out file (`heldout_prompt.md` + labels) was written by the project owner. The `dev_edge_cases` file
(split `dev`) holds messy real-world phrasing (pasted bullets, PDF artifacts, passive and heading deadlines,
descriptive distractors); its labels were written before the rule changes they measure. The split `held-out-v2`
(`heldout_v2_circuits.md`, `heldout_v2_datalab.md`) holds two owner prompts first seen after the v2 rule freeze;
it is scored with `npm run eval:prompt -- --split held-out-v2` and recorded in [PROMPT_EVAL.md](PROMPT_EVAL.md).

## Unit and categories

The unit is one sentence as ClearPack segments it (headings and list items count as sentences; display
math is not a sentence). A sentence gets zero or more of three labels.

**action**: the sentence tells the reader to do a task they will hand in or be checked on.
- Yes: imperatives ("Combine your solutions...", "Pre-lab: answer the three questions..."); directives with
  the reader as the subject ("you will design...", "each person must write up..."); questions in a list of
  exercises (they are tasks to answer); a passive hand-in step ("All data must be submitted to the portal").
- No: learning objectives ("you should be able to compute"); expository imperatives in explanations
  ("Suppose...", "Notice that...", "Let f(x) = ...", "imagine..."); what the instructor or course does;
  optional or extra-credit activities; past events; a bare prohibition ("Don't report more than two figures"
  is a constraint only).

**constraint**: the sentence sets a rule or limit on how the work is done, written, handed in or graded.
- (a) amount or size limits: word, page or sentence counts; at least / at most / minimum / up to N;
- (b) prohibitions and exclusions: not permitted, do not, without, rather than, no ...;
- (c) a required format, medium or channel for the answer or the submission: a single PDF, APA style,
  "with units", rounding to N places, significant figures, an exact answer, the course portal;
- (d) collaboration and integrity rules: who you may work with, "in your own words", listing collaborators;
- (e) grading consequences and penalties: late penalties, "earns at most one point", "cannot be graded";
- (f) content the submission must contain, even when stated as a description ("Every graph needs a caption").
- Not constraints: the mathematical method that defines the task itself ("Use the formula to solve",
  "using four subintervals"); grading weights given as information; a step order ("Before collecting data").

**deadline**: the sentence gives a time by which the reader must do or hand in something, or a cutoff after
which work is refused: a weekday, date, clock time, relative time ("within 48 hours") or course event
("before your scheduled lab session begins").
- Not deadlines: office hours and other schedules, optional sessions, past events, years, and step orders.
- A heading never carries an action or a constraint, but a heading that states a due time ("Due Friday at 5 p.m.")
  carries a deadline.
- `when` records the deadline phrase verbatim, for side-by-side comparison only (it is not scored).

A sentence can carry any combination of labels. A borderline call gets a `note`.

## File format

```json
{ "sample": "calculus_pset.md", "split": "in-sample", "labeledBy": "...", "guide": "docs/LABELING.md",
  "sentences": [ { "quote": "Combine your solutions", "labels": ["action", "constraint", "deadline"],
                   "when": "by Friday at 11:59 p.m.", "note": "optional" } ] }
```

`quote` is a case-sensitive piece of the sentence text, without math. The eval refuses to score a file unless
every quote matches exactly one sentence and every sentence is matched by at least one quote, so labels cannot
silently drift away from the segmentation. A sentence matched by two quotes means the segmenter merged two labeled
sentences: each label is scored against the merged sentence and the merge is reported.

## Scoring

Per category, over all sentences of a split: a true positive is a sentence whose labels and predictions both
contain the category. Precision = TP / predicted, recall = TP / labeled, reported with n. In-sample and held-out
are reported separately and never pooled.
