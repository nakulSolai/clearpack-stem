import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Sentence } from '../src/core/types.ts';
import { allSentences, buildPack } from '../src/core/pack.ts';
import { LabelError, alignLabels, loadLabelFiles, mergedSentences, scoreRows } from './eval-prompt.ts';
import type { LabelFile } from './eval-prompt.ts';
import { SAMPLES_DIR, loadSamples } from './packs.ts';

// Only the in-sample label files are exercised here. The held-out files are scored by `npm run eval:prompt` alone;
// the two tests below read their label metadata and file names only, never their analysis.
test('held-out splits hold exactly the owner files', async () => {
  const files = await loadLabelFiles();
  const bySplit = (s: string): string[] => files.filter((f) => f.split === s).map((f) => f.sample);
  assert.deepEqual(bySplit('held-out'), ['heldout_prompt.md']);
  assert.deepEqual(bySplit('held-out-v2'), ['heldout_v2_circuits.md', 'heldout_v2_datalab.md']);
});

test('held-out and dev samples never become demo packs (so verify:pack never builds them)', async () => {
  const names = (await loadSamples()).map((s) => s.name);
  assert.ok(names.length > 0);
  for (const n of names) assert.ok(!n.startsWith('heldout_') && !n.startsWith('dev_'), n);
});

test('every in-sample label file lines up one-to-one with the segmentation', async () => {
  const files = (await loadLabelFiles()).filter((f) => f.split === 'in-sample');
  assert.deepEqual(files.map((f) => f.sample), ['calculus_pset.md', 'oer_chapter.md', 'physics_lab.md']);
  for (const f of files) {
    const sentences = allSentences(buildPack(await readFile(join(SAMPLES_DIR, f.sample), 'utf8')));
    const pairs = alignLabels(f, sentences);
    assert.equal(pairs.length, sentences.length, f.sample);
    assert.deepEqual(mergedSentences(pairs), [], `${f.sample}: no labeled sentences merged`);
  }
});

test('alignment refuses ambiguous, missing and unlabeled sentences, and reports merges', () => {
  const sentences: Sentence[] = ['Solve it.', 'Solve it again.'].map((plain, i) =>
    ({ id: `s${i + 1}` as Sentence['id'], blockId: 'b1', span: { start: 0, end: 1 }, plain, runs: [] }));
  const file = (quotes: string[]): LabelFile => ({ file: 't.labels.json', sample: 't.md', split: 'in-sample', labeledBy: '', sentences: quotes.map((quote) => ({ quote, labels: [] })) });
  assert.throws(() => alignLabels(file(['Solve it']), sentences), LabelError, 'one quote matching two sentences');
  assert.throws(() => alignLabels(file(['nowhere', 'again']), sentences), LabelError, 'a quote matching nothing');
  assert.throws(() => alignLabels(file(['again']), sentences), LabelError, 'a sentence with no label');
  assert.equal(alignLabels(file(['Solve it.', 'again']), sentences).length, 2);
  const merged = alignLabels(file(['Solve it.', 'Solve it again', 'again.']), sentences);
  assert.deepEqual(mergedSentences(merged), ['s2'], 'two labels inside one sentence are scored and reported as a merge');
});

test('scores: precision over predicted, recall over labeled, n/a when nothing was predicted', () => {
  const row = (gold: string[], pred: string[]) => ({ sample: 'x', sentenceId: 's1' as const, text: '', gold, pred, goldWhen: null, predWhen: null, cues: {} }) as never;
  const s = scoreRows([row(['action'], ['action', 'constraint']), row(['action', 'deadline'], []), row([], [])]);
  const by = Object.fromEntries(s.map((c) => [c.category, c]));
  assert.deepEqual([by.action?.tp, by.action?.fn, by.action?.precision, by.action?.recall], [1, 1, 1, 0.5]);
  assert.deepEqual([by.constraint?.fp, by.constraint?.precision, by.constraint?.recall], [1, 0, null]);
  assert.deepEqual([by.deadline?.fn, by.deadline?.precision, by.deadline?.recall], [1, null, 0]);
  assert.deepEqual([by.all?.tp, by.all?.fp, by.all?.fn], [1, 1, 2]);
});
