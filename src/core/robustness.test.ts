import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PackDocument } from './types.ts';
import { allSentences, buildPack } from './pack.ts';
import { MATH_PLACEHOLDER } from './text.ts';

/** Deterministic PRNG (mulberry32), so a failure is reproducible from its seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TOKENS = ['Submit', 'submit', 'by', 'before', 'on', 'at', 'due', 'Due:', 'Friday', 'Fri', 'Dec', '20', '11:59', 'p.m.', 'PM',
  'ET', '\u2022', '(a)', '1.', '-', '*', '**', '_', '$x$', '$$', '\\frac{', '}', 'must', 'not', 'rather than', 'no', 'limit',
  'period', 'word', 'you', 'your', 'essay', 'optional', 'extra credit', 'Last', '.', ',', ':', '?', '\n', '\n\n', '#', '##',
  '\u2019', '\u200B', '\uFB01', '%', '5%', '500', 'words', 'pages', 'Don\u2019t', 'Be sure to', 'within', '48 hours', 'class',
  'the', 'deadline', 'cutoff', 'once', '\u00E9', '\u{1F600}', '<script>', '&', '\t', '\uFFFC', 'Eq.', 'et al.', 'derivative'];

/** Structural promises every PackDocument keeps, whatever the input. */
function checkInvariants(doc: PackDocument, label: string): void {
  assert.ok(!doc.warnings.some((w) => w.code === 'pack-internal-error'), `${label}: no internal error`);
  const sentences = allSentences(doc);
  const byId = new Map(sentences.map((s) => [s.id, s]));
  for (const s of sentences) {
    const joined = s.runs.map((r) => (r.kind === 'math' ? MATH_PLACEHOLDER : r.text)).join('');
    assert.equal(joined, s.plain, `${label}: runs rebuild ${s.id}`);
  }
  for (const h of doc.glossaryHits) {
    assert.equal(byId.get(h.sentenceId)?.plain.slice(h.start, h.end), h.text, `${label}: hit ${h.id} points at its text`);
  }
  const itemIds = new Set(doc.prompt.items.map((i) => i.id));
  for (const st of doc.prompt.steps) {
    // buildPack never makes a step without a sentence; only Studio edits do (stepEdits.ts).
    assert.ok(st.sentenceId !== null && byId.has(st.sentenceId), `${label}: step ${st.id} has a sentence`);
    assert.ok(st.itemIds.length > 0 && st.itemIds.every((id) => itemIds.has(id)), `${label}: step ${st.id} items exist`);
  }
  for (const it of doc.prompt.items) {
    assert.ok(it.cues.length > 0, `${label}: item ${it.id} has evidence`);
    assert.equal(it.when !== null, it.category === 'deadline' && it.when !== null, `${label}: only deadlines carry when`);
    if (it.category === 'deadline') assert.ok(it.when !== null && it.when.length > 0, `${label}: deadline ${it.id} quotes its phrase`);
  }
  assert.equal(doc.stats.actions + doc.stats.constraints + doc.stats.deadlines, doc.prompt.items.length, `${label}: stats add up`);
}

test('fuzz: 800 random token soups build without errors and keep every invariant', () => {
  for (let seed = 1; seed <= 800; seed++) {
    const next = rng(seed);
    const n = 3 + Math.floor(next() * 60);
    let md = '';
    for (let i = 0; i < n; i++) md += TOKENS[Math.floor(next() * TOKENS.length)] + (next() < 0.7 ? ' ' : '');
    const doc = buildPack(md);
    checkInvariants(doc, `seed ${seed}`);
    assert.deepEqual(buildPack(md), doc, `seed ${seed}: deterministic`);
  }
});

test('the real samples keep every invariant', async () => {
  const { readFileSync } = await import('node:fs');
  for (const name of ['calculus_pset', 'physics_lab', 'oer_chapter', 'broken_math', 'dev_edge_cases']) {
    checkInvariants(buildPack(readFileSync(new URL(`../samples/${name}.md`, import.meta.url), 'utf8')), name);
  }
});

test('pathological inputs stay fast (each well under a second)', () => {
  const cases: [string, string][] = [
    ['no spaces', 'x'.repeat(200_000)],
    ['commas', 'a,'.repeat(100_000)],
    ['anchors', 'by on at '.repeat(22_000)],
    ['dated sentences', 'Submit it on Friday at 5 p.m. '.repeat(6_500)],
    ['negations', 'no '.repeat(66_000)],
    ['enumerators', '(a) '.repeat(50_000)],
    ['bullets', '\u2022 Submit it by Friday.\n'.repeat(8_000)],
    ['ambiguous terms', 'limit period domain factor '.repeat(7_000)],
  ];
  for (const [name, md] of cases) {
    const t0 = performance.now();
    const doc = buildPack(md);
    const ms = performance.now() - t0;
    assert.ok(ms < 1000, `${name}: ${ms.toFixed(0)} ms`);
    assert.ok(!doc.warnings.some((w) => w.code === 'pack-internal-error'), `${name}: no internal error`);
  }
});
