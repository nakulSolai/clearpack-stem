/**
 * eval:prompt, PromptClear precision and recall against the hand labels in src/samples/*.labels.json.
 * In-sample and held-out are scored and printed separately, never pooled. The scoring unit is a sentence.
 *
 *   node scripts/eval-prompt.ts [--split=in-sample|dev|held-out|held-out-v2|all] [--json=<path>]
 *
 * Splits: in-sample (rules written from these), dev (edge cases written to stress the rules; also tuned on),
 * held-out (the owner's prompt; blind for v1 only), held-out-v2 (two owner prompts first seen after the v2 rule
 * freeze; blind for v2). Each split also lists, per file, the glossary terms the pack defines and the pack's
 * warnings (malformed math and similar). Exit 0 = scored (scores are reported, not gated); 2 = a label file is malformed
 * or does not line up with the segmentation: every quote must match exactly one sentence and every sentence must
 * hold at least one quote. When the segmenter merges two labeled sentences into one, each label is scored against
 * the merged sentence and the merge is reported as a segmentation error.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import type { PackDocument, PromptCategory, Sentence, SentenceId } from '../src/core/types.ts';
import { allSentences, buildPack } from '../src/core/pack.ts';
import { ROOT, SAMPLES_DIR } from './packs.ts';

export const SPLITS = ['in-sample', 'dev', 'held-out', 'held-out-v2'] as const;
export type Split = typeof SPLITS[number];
const isSplit = (v: unknown): v is Split => SPLITS.some((s) => s === v);
export interface LabelEntry { readonly quote: string; readonly labels: readonly PromptCategory[]; readonly when?: string; readonly note?: string }
export interface LabelFile { readonly file: string; readonly sample: string; readonly split: Split; readonly labeledBy: string; readonly sentences: readonly LabelEntry[] }
export interface ScoredSentence {
  readonly sample: string; readonly sentenceId: SentenceId; readonly text: string;
  readonly gold: readonly PromptCategory[]; readonly pred: readonly PromptCategory[];
  readonly goldWhen: string | null; readonly predWhen: string | null;
  readonly cues: Readonly<Partial<Record<PromptCategory, readonly string[]>>>;
}
export interface CategoryScore {
  readonly category: PromptCategory | 'all'; readonly labeled: number; readonly predicted: number;
  readonly tp: number; readonly fp: number; readonly fn: number; readonly precision: number | null; readonly recall: number | null;
}
export interface SplitReport {
  readonly split: Split; readonly files: readonly string[]; readonly sentences: number;
  readonly scores: readonly CategoryScore[]; readonly rows: readonly ScoredSentence[];
  /** Sentences that hold more than one labeled sentence: segmentation errors. */
  readonly merged: readonly string[];
  /** Per file: glossary terms the pack defines and the pack's warnings. Reported, not scored. */
  readonly checks: readonly PackCheck[];
}
export interface PackCheck { readonly sample: string; readonly glossary: readonly string[]; readonly warnings: readonly string[] }

const CATEGORIES: readonly PromptCategory[] = ['action', 'constraint', 'deadline'];
export class LabelError extends Error {}

const isCategory = (v: unknown): v is PromptCategory => v === 'action' || v === 'constraint' || v === 'deadline';

/** Reads and validates every *.labels.json in `dir`. */
export async function loadLabelFiles(dir: string = SAMPLES_DIR): Promise<LabelFile[]> {
  const names = (await readdir(dir)).filter((f) => f.endsWith('.labels.json')).sort();
  const out: LabelFile[] = [];
  for (const name of names) {
    const raw = JSON.parse(await readFile(join(dir, name), 'utf8')) as Record<string, unknown>;
    const where = (msg: string): LabelError => new LabelError(`${name}: ${msg}`);
    if (typeof raw.sample !== 'string') throw where('"sample" must be a file name');
    if (!isSplit(raw.split)) throw where(`"split" must be one of ${SPLITS.map((s) => `"${s}"`).join(', ')}`);
    if (!Array.isArray(raw.sentences)) throw where('"sentences" must be an array');
    const sentences = raw.sentences.map((s: unknown, i: number): LabelEntry => {
      const e = s as Record<string, unknown>;
      if (typeof e.quote !== 'string' || e.quote.trim() === '') throw where(`sentence ${i + 1}: "quote" must be non-empty text`);
      if (!Array.isArray(e.labels) || !e.labels.every(isCategory)) throw where(`sentence ${i + 1}: "labels" must list action/constraint/deadline`);
      if (e.labels.includes('deadline') && typeof e.when !== 'string') throw where(`sentence ${i + 1}: a deadline needs "when"`);
      return { quote: e.quote, labels: e.labels, ...(typeof e.when === 'string' ? { when: e.when } : {}), ...(typeof e.note === 'string' ? { note: e.note } : {}) };
    });
    out.push({ file: name, sample: raw.sample, split: raw.split, labeledBy: String(raw.labeledBy ?? ''), sentences });
  }
  return out;
}

/**
 * Pairs every label entry with the one sentence that contains its quote, in label order. Throws a LabelError
 * when a quote matches zero or several sentences, or when a sentence holds no quote at all.
 */
export function alignLabels(file: LabelFile, sentences: readonly Sentence[]): { readonly entry: LabelEntry; readonly sentence: Sentence }[] {
  const out: { entry: LabelEntry; sentence: Sentence }[] = [];
  const covered = new Set<SentenceId>();
  for (const entry of file.sentences) {
    const hits = sentences.filter((s) => s.plain.includes(entry.quote));
    if (hits.length !== 1) throw new LabelError(`${file.file}: quote "${entry.quote}" matches ${hits.length} sentences (needs exactly 1)`);
    const s = hits[0] as Sentence;
    covered.add(s.id);
    out.push({ entry, sentence: s });
  }
  const missing = sentences.filter((s) => !covered.has(s.id));
  if (missing.length > 0) {
    throw new LabelError(`${file.file}: ${missing.length} sentence(s) have no label, first: ${missing[0]?.id} "${missing[0]?.plain.slice(0, 60)}"`);
  }
  return out;
}

/** Sentence ids that hold more than one label entry (the segmenter merged labeled sentences). */
export function mergedSentences(pairs: readonly { readonly sentence: Sentence }[]): SentenceId[] {
  const seen = new Map<SentenceId, number>();
  for (const p of pairs) seen.set(p.sentence.id, (seen.get(p.sentence.id) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([id]) => id);
}

/** Gold and predicted categories for every labeled sentence of one sample (one row per label entry). */
export function scoreSample(file: LabelFile, doc: PackDocument): ScoredSentence[] {
  const pairs = alignLabels(file, allSentences(doc));
  const steps = new Map(doc.prompt.steps.map((st) => [st.sentenceId, st]));
  const items = doc.prompt.items;
  return pairs.map(({ entry: label, sentence: s }): ScoredSentence => {
    const step = steps.get(s.id);
    const cues: Partial<Record<PromptCategory, readonly string[]>> = {};
    for (const it of items) if (it.sentenceId === s.id) cues[it.category] = it.cues.map((c) => c.text);
    return {
      sample: file.sample, sentenceId: s.id, text: s.plain.replace(/\uFFFC/g, '[math]'),
      gold: CATEGORIES.filter((c) => label.labels.includes(c)), pred: step ? step.categories : [],
      goldWhen: label.when ?? null, predWhen: step?.when ?? null, cues,
    };
  });
}

const ratio = (num: number, den: number): number | null => (den === 0 ? null : num / den);

export function scoreRows(rows: readonly ScoredSentence[]): CategoryScore[] {
  const per = CATEGORIES.map((category): CategoryScore => {
    let tp = 0, fp = 0, fn = 0;
    for (const r of rows) {
      const g = r.gold.includes(category);
      const p = r.pred.includes(category);
      if (g && p) tp++; else if (p) fp++; else if (g) fn++;
    }
    return { category, labeled: tp + fn, predicted: tp + fp, tp, fp, fn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn) };
  });
  const sum = (k: 'tp' | 'fp' | 'fn'): number => per.reduce((n, s) => n + s[k], 0);
  const tp = sum('tp'), fp = sum('fp'), fn = sum('fn');
  return [...per, { category: 'all', labeled: tp + fn, predicted: tp + fp, tp, fp, fn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn) }];
}

export async function evaluate(files: readonly LabelFile[], split: Split): Promise<SplitReport> {
  const chosen = files.filter((f) => f.split === split);
  const rows: ScoredSentence[] = [];
  const merged: string[] = [];
  const checks: PackCheck[] = [];
  for (const f of chosen) {
    const markdown = (await readFile(join(SAMPLES_DIR, f.sample), 'utf8')).replace(/^\uFEFF/, '');
    const doc = buildPack(markdown);
    rows.push(...scoreSample(f, doc));
    merged.push(...mergedSentences(alignLabels(f, allSentences(doc))).map((id) => `${f.sample} ${id}`));
    checks.push({
      sample: f.sample,
      glossary: doc.glossary.map((g) => g.term),
      warnings: doc.warnings.map((w) => `${w.code}${w.mathId === null ? '' : ` (${w.mathId})`}: ${w.message}`),
    });
  }
  return { split, files: chosen.map((f) => f.sample), sentences: rows.length, scores: scoreRows(rows), rows, merged, checks };
}

/** sha256 (first 16 hex) of the rule source, printed with every run so a frozen run can be matched to a commit. */
export async function rulesFingerprint(): Promise<string> {
  const src = await readFile(join(ROOT, 'src', 'core', 'promptClear.ts'), 'utf8');
  return createHash('sha256').update(src.replace(/\r\n/g, '\n')).digest('hex').slice(0, 16);
}

const pct = (v: number | null): string => (v === null ? 'n/a' : v.toFixed(3));
const short = (t: string, n = 90): string => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

function printSplit(r: SplitReport): void {
  const title = r.split === 'in-sample'
    ? 'IN-SAMPLE (the rules were written from these labels, so these scores are optimistic by construction)'
    : r.split === 'dev'
      ? 'DEV / EDGE CASES (written to stress messy real-world input; rules were improved against it, so it is in-sample too)'
      : r.split === 'held-out'
        ? 'HELD-OUT (labels written by the project owner; see docs/PROMPT_EVAL.md for which rule version saw it blind)'
        : 'HELD-OUT v2 (owner prompts first seen after the v2 rule freeze; see docs/PROMPT_EVAL.md for the blind record)';
  console.log(`\n${title}`);
  console.log(`files: ${r.files.join(', ')}  ·  labeled sentences: ${r.sentences}  ·  segmentation merges: ${r.merged.length}${r.merged.length > 0 ? ` (${r.merged.join(', ')})` : ''}\n`);
  const header = ['category', 'labeled', 'predicted', 'TP', 'FP', 'FN', 'precision', 'recall'];
  const body = r.scores.map((s) => [s.category, String(s.labeled), String(s.predicted), String(s.tp), String(s.fp), String(s.fn), pct(s.precision), pct(s.recall)]);
  const widths = header.map((h, c) => Math.max(h.length, ...body.map((row) => (row[c] ?? '').length)));
  const line = (cells: readonly string[]): string => cells.map((cell, c) => (c === 0 ? cell.padEnd(widths[c] ?? 0) : cell.padStart(widths[c] ?? 0))).join('  ');
  console.log(line(header));
  for (const row of body) console.log(line(row));

  const misses: string[] = [];
  for (const row of r.rows) {
    for (const c of CATEGORIES) {
      const g = row.gold.includes(c), p = row.pred.includes(c);
      if (g && !p) misses.push(`  FN ${c.padEnd(10)} ${row.sample} ${row.sentenceId}: "${short(row.text)}"`);
      if (p && !g) misses.push(`  FP ${c.padEnd(10)} ${row.sample} ${row.sentenceId}: "${short(row.text)}"  cues: ${(row.cues[c] ?? []).map((t) => `"${t}"`).join(', ')}`);
    }
  }
  console.log(`\nmisses (${misses.length}):`);
  console.log(misses.length > 0 ? misses.join('\n') : '  none');

  const dl = r.rows.filter((row) => row.goldWhen !== null || row.predWhen !== null);
  if (dl.length > 0) {
    console.log('\ndeadline phrases (not scored; shown side by side):');
    for (const row of dl) console.log(`  ${row.sample} ${row.sentenceId}: labeled ${row.goldWhen === null ? '-' : `"${row.goldWhen}"`}  ·  predicted ${row.predWhen === null ? '-' : `"${row.predWhen}"`}`);
  }

  console.log('\npack checks (not scored):');
  for (const c of r.checks) {
    console.log(`  ${c.sample}: glossary terms (${c.glossary.length}): ${c.glossary.length > 0 ? c.glossary.join(', ') : 'none'}`);
    console.log(`  ${c.sample}: warnings (${c.warnings.length})${c.warnings.length > 0 ? `:\n${c.warnings.map((w) => `    ${w}`).join('\n')}` : ''}`);
  }
}

async function main(): Promise<number> {
  // Accepts `--name=value` and `--name value`; a bare `--name` yields '' so it is rejected rather than ignored.
  const arg = (name: string): string | undefined => {
    const argv = process.argv.slice(2);
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i] ?? '';
      if (a.startsWith(`--${name}=`)) return a.slice(name.length + 3);
      if (a === `--${name}`) return argv[i + 1] ?? '';
    }
    return undefined;
  };
  const which = arg('split') ?? 'all';
  if (which !== 'all' && !isSplit(which)) {
    console.error(`eval:prompt: --split must be ${SPLITS.join(', ')} or all`);
    return 2;
  }
  const splits: readonly Split[] = which === 'all' ? SPLITS : [which];
  try {
    const files = await loadLabelFiles();
    const fingerprint = await rulesFingerprint();
    console.log(`eval:prompt  ·  rules: src/core/promptClear.ts sha256 ${fingerprint}  ·  unit: sentence  ·  guide: docs/LABELING.md`);
    const reports: SplitReport[] = [];
    for (const s of splits) {
      const r = await evaluate(files, s);
      if (r.files.length === 0) { console.log(`\n${s}: no label files`); continue; }
      reports.push(r);
      printSplit(r);
    }
    const json = arg('json');
    if (json !== undefined) {
      const path = join(ROOT, json);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, `${JSON.stringify({ rules: fingerprint, reports }, null, 2)}\n`, 'utf8');
      console.log(`\nwrote ${relative(ROOT, path)}`);
    }
    return 0;
  } catch (err) {
    console.error(`eval:prompt: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }
}

if (import.meta.main) process.exitCode = await main();
