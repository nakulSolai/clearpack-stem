import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Block, MathRun, PackOptions, Sentence, TextRun } from './types.ts';
import { allSentences, buildPack, mathById, sentenceDisplayText } from './pack.ts';
import { validateMathTree } from './mathTree.ts';
import { INJECTION_CASES, MALFORMED_CASES } from './testdata.ts';

const SPEC_SPEECH = 'x equals fraction, numerator: negative b plus square root of b squared minus 4 a c, end root; '
  + 'denominator: 2 a; end fraction';
const sample = (name: string): string => readFileSync(new URL(`../samples/${name}.md`, import.meta.url), 'utf8');
const textOf = (s: Sentence): string => s.runs.map((r) => (r.kind === 'math' ? `[${r.mathId}]` : r.text)).join('');

test('math gets ids m1..mN in document order, inline and display alike', () => {
  const md = '# Roots of $f$\n\nLet $a$ and $b$ be given.\n\n$$x = 1$$\n\n- item $c$\n- item $d$\n\nEnd $e$.\n';
  const doc = buildPack(md);
  assert.deepEqual(doc.math.map((m) => [m.id, m.source, m.display]), [
    ['m1', 'f', false], ['m2', 'a', false], ['m3', 'b', false], ['m4', 'x = 1', true],
    ['m5', 'c', false], ['m6', 'd', false], ['m7', 'e', false],
  ]);
  for (const m of doc.math) {
    assert.equal(md.slice(m.span.start, m.span.end), m.source);
    assert.deepEqual(validateMathTree(m.root, m.id), []);
    assert.equal(mathById(doc, m.id), m);
  }
  assert.equal(mathById(doc, 'm99'), null);
  const display = doc.blocks.find((b) => b.kind === 'math');
  assert.equal(display?.kind === 'math' && display.mathId, 'm4');
});

test('sentences get ids s1.. in document order, with runs cut at sentence edges', () => {
  const md = 'First **bold one. Second** with $x+1$ math. Third.\n\n1. Item one. Item two.\n2. Last\n';
  const doc = buildPack(md);
  const sentences = allSentences(doc);
  assert.deepEqual(sentences.map((s) => s.id), ['s1', 's2', 's3', 's4', 's5', 's6']);
  assert.deepEqual(sentences.map(textOf), ['First bold one.', 'Second with [m1] math.', 'Third.', 'Item one.', 'Item two.', 'Last']);
  const [s1, s2] = sentences as [Sentence, Sentence];
  assert.deepEqual(s1.runs, [
    { kind: 'text', text: 'First ', strong: false, em: false },
    { kind: 'text', text: 'bold one.', strong: true, em: false },
  ]);
  assert.deepEqual(s2.runs[0], { kind: 'text', text: 'Second', strong: true, em: false } satisfies TextRun);
  assert.deepEqual(s2.runs[2], { kind: 'math', mathId: 'm1', strong: false, em: false } satisfies MathRun);
  assert.equal(s2.plain, 'Second with \uFFFC math.');
  // Spans index the source: the bold sentence ends after "one." inside the ** markers.
  assert.equal(md.slice(s1.span.start, s1.span.end), 'First **bold one.');
  assert.equal(md.slice(s2.span.start, s2.span.end), 'Second** with $x+1$ math.');
  const list = doc.blocks[1];
  assert.equal(list?.kind, 'list');
  if (list?.kind === 'list') {
    assert.deepEqual([list.id, ...list.items.map((i) => i.id)], ['b2', 'b3', 'b4']);
    assert.deepEqual(list.items[0]?.sentences.map((s) => s.blockId), ['b3', 'b3']);
  }
  assert.equal(sentenceDisplayText(s2, doc.math), 'Second with x plus 1 math.');
});

test('a sentence spanning a line join maps back to the source', () => {
  const md = 'One sentence that\ncontinues here. Next.\n';
  const [s1, s2] = allSentences(buildPack(md)) as [Sentence, Sentence];
  assert.equal(s1.plain, 'One sentence that continues here.');
  assert.equal(md.slice(s1.span.start, s1.span.end), 'One sentence that\ncontinues here.');
  assert.equal(md.slice(s2.span.start, s2.span.end), 'Next.');
});

test('the spec equation becomes the expected MathExpression', () => {
  const doc = buildPack('$$x = \\frac{-b + \\sqrt{b^2 - 4ac}}{2a}$$\n');
  const [m] = doc.math;
  assert.ok(m);
  assert.equal(m.id, 'm1');
  assert.equal(m.display, true);
  assert.equal(m.source, 'x = \\frac{-b + \\sqrt{b^2 - 4ac}}{2a}');
  assert.equal(m.speech, SPEC_SPEECH);
  assert.deepEqual(m.issues, []);
  assert.equal(m.root.kind, 'row');
  assert.ok(m.nodeCount > 15);
  assert.equal(doc.stats.math, 1);
  assert.equal(doc.stats.mathDisplay, 1);
  assert.equal(doc.stats.mathNodes, m.nodeCount);
});

test('the calculus sample: first display equation, no warnings, title from the heading', () => {
  const doc = buildPack(sample('calculus_pset'));
  assert.deepEqual(doc.warnings, []);
  assert.equal(doc.title, 'Problem Set 4: Equations, Integrals and Limits');
  const first = doc.math.find((m) => m.display);
  assert.equal(first?.speech, SPEC_SPEECH);
  assert.equal(doc.stats.mathWithIssues, 0);
  assert.equal(doc.stats.sentences, 36); // counted by hand in src/samples/calculus_pset.md
});

test('every sample builds without warnings except the malformed demo', () => {
  for (const name of ['calculus_pset', 'physics_lab', 'oer_chapter']) {
    const doc = buildPack(sample(name));
    assert.deepEqual(doc.warnings.filter((w) => w.severity === 'warning'), [], name);
    for (const m of doc.math) assert.deepEqual(m.issues, [], `${name} ${m.id}: ${m.source}`);
  }
  const broken = buildPack(sample('broken_math'));
  assert.deepEqual(broken.warnings.map((w) => w.code), ['math-unbalanced', 'math-unsupported-environment', 'math-unknown-command']);
});

test('math warnings carry the line, the math id and a source span', () => {
  const md = 'Intro line.\n\nSecond paragraph.\n\n$$y = \\foo{x} + 1$$\n\nText $\\frac{a$ here.\n';
  const doc = buildPack(md);
  assert.deepEqual(doc.warnings.map((w) => [w.code, w.line, w.mathId]), [
    ['math-unknown-command', 5, 'm1'],
    ['math-unbalanced', 7, 'm2'],
  ]);
  const w = doc.warnings[0];
  assert.ok(w?.span);
  assert.equal(md.slice(w.span.start, w.span.end), '\\foo{x}');
  assert.equal(doc.stats.mathWithIssues, 2);
  assert.equal(doc.stats.warnings, 2);
});

test('markdown warnings keep their line numbers', () => {
  const doc = buildPack('Fine.\n\nHello <b>there</b>.\n\n$$x + 1\n\nAfter.\n');
  assert.deepEqual(doc.warnings.map((w) => [w.code, w.line]), [['md-raw-html-escaped', 3], ['md-unclosed-display-math', 5]]);
});

test('title: option, then first heading (math spoken), then "Study Pack"', () => {
  assert.equal(buildPack('# Heading\n\nText.', { title: '  Given  ' }).title, 'Given');
  // The title option gets the Markdown's character cleanup: controls and lone surrogates become U+FFFD.
  assert.equal(buildPack('x', { title: 'a\uD800b\u0000c\n\t d' }).title, 'a\uFFFDb\uFFFDc d');
  assert.equal(buildPack('# H', { title: ' \n\t ' }).title, 'H');
  assert.equal(buildPack('x', { title: 'y'.repeat(500) }).title.length, 200);
  assert.equal(buildPack('Intro.\n\n## Area of $\\pi r^2$\n').title, 'Area of pi r squared');
  assert.equal(buildPack('No heading here.').title, 'Study Pack');
  assert.equal(buildPack('').title, 'Study Pack');
});

test('maxChars truncates and warns; CRLF is normalized', () => {
  const doc = buildPack('# T\r\n\r\nabcdefghij klmnop', { maxChars: 10 });
  assert.deepEqual(doc.warnings.map((w) => w.code), ['md-input-truncated']);
  assert.equal(doc.warnings[0]?.line, 3);
  assert.deepEqual(allSentences(doc).map((s) => s.plain), ['T', 'abcde']);
  assert.equal(doc.stats.sourceChars, 24);
});

test('stats count blocks, sentences, words and math', () => {
  const doc = buildPack('# Title\n\nOne two $x$ three. Four.\n\n---\n\n$$y$$\n');
  assert.equal(doc.stats.blocks, 4);
  assert.equal(doc.stats.sentences, 3);
  assert.equal(doc.stats.words, 1 + 4 + 1);
  assert.equal(doc.stats.math, 2);
  assert.equal(doc.stats.mathDisplay, 1);
  assert.deepEqual([doc.glossaryHits, doc.glossary, doc.prompt], [[], [], { items: [], steps: [] }]);
});

test('an internal error returns a one-paragraph document with pack-internal-error', () => {
  const hostile = { get title(): string { throw new Error('boom'); } } as unknown as PackOptions;
  const doc = buildPack('# T\n\nSome $x$ text.\r\n', hostile);
  assert.deepEqual(doc.warnings.map((w) => w.code), ['pack-internal-error']);
  assert.equal(doc.blocks.length, 1);
  const b = doc.blocks[0] as Block;
  assert.equal(b.kind, 'paragraph');
  assert.equal(b.kind === 'paragraph' && b.sentences[0]?.plain, '# T\n\nSome $x$ text.');
  assert.equal(doc.title, 'Study Pack');
});

test('buildPack is total and deterministic on the hostile corpus and non-strings', () => {
  for (const c of [...MALFORMED_CASES, ...INJECTION_CASES]) {
    const a = buildPack(c.markdown);
    assert.deepEqual(a, buildPack(c.markdown), c.name);
    if (c.expectWarning) assert.ok(a.warnings.some((w) => w.code === c.expectWarning), `${c.name}: ${a.warnings.map((w) => w.code)}`);
    a.math.forEach((m, i) => assert.equal(m.id, `m${i + 1}`));
    for (const s of allSentences(a)) assert.ok(!s.runs.some((r) => r.kind === 'text' && r.text.includes('\uFFFC')), c.name);
  }
  assert.equal(buildPack(null as unknown as string).blocks.length, 0);
  assert.equal(buildPack(42 as unknown as string).title, 'Study Pack');
});

test('one long paragraph of short sentences builds in linear time', () => {
  // Sentence runs used to be rescanned per sentence: 196 KB of this took 19 s.
  for (const [unit, count] of [['A $x$. ', 14_300], ['A *b* c. ', 11_000]] as const) {
    const md = unit.repeat(count);
    const t0 = performance.now();
    const doc = buildPack(md);
    const ms = performance.now() - t0;
    assert.ok(md.length > 98_000);
    assert.ok(ms < 1000, `${unit}: ${Math.round(ms)} ms`);
    const sentences = allSentences(doc);
    assert.equal(sentences.length, count);
    const last = sentences[count - 1] as Sentence;
    assert.equal(md.slice(last.span.start, last.span.end), unit.trim());
  }
});

test('a 200 KB input builds in well under a second', () => {
  const para = 'The derivative of $x^2$ is $2x$, and we check it by the limit definition. ';
  const md = Array.from({ length: 2700 }, (_, i) => (i % 20 === 0 ? `\n\n## Part ${i}\n\n` : para)).join('');
  const t0 = performance.now();
  const doc = buildPack(md);
  const ms = performance.now() - t0;
  assert.ok(md.length > 190_000);
  assert.ok(ms < 1000, `${Math.round(ms)} ms`);
  assert.ok(doc.math.length > 4000);
});

test('glossary: terms become TermRuns, hits are numbered, the first of each entry is marked', () => {
  const doc = buildPack('# Limits and the derivative\n\nThe derivative is a limit. A second limit, then a **definite integral**.\n');
  assert.deepEqual(doc.glossaryHits.map((h) => `${h.id}:${h.entryId}:${h.sentenceId}:${h.first}`),
    ['g1:derivative:s2:true', 'g2:limit:s2:true', 'g3:limit:s3:false', 'g4:definite-integral:s3:true'], 'headings are skipped by default');
  assert.deepEqual(doc.glossary.map((g) => [g.entryId, g.hitIds.join(',')]), [['derivative', 'g1'], ['limit', 'g2,g3'], ['definite-integral', 'g4']]);
  const s3 = allSentences(doc)[2] as Sentence;
  assert.deepEqual(s3.runs.map((r) => `${r.kind}:${r.kind === 'math' ? '' : r.text}${r.kind === 'term' ? `:${r.hitId}` : ''}${r.strong ? ':b' : ''}`),
    ['text:A second ', 'term:limit:g3', 'text:, then a ', 'term:definite integral:g4:b', 'text:.']);
  assert.equal(textOf(s3), s3.plain, 'splitting runs never changes the text');
  assert.deepEqual([doc.stats.glossaryHits, doc.stats.glossaryTerms], [4, 3]);
});

test('glossary: headings opt in; a term split by emphasis or math is left alone; a custom lexicon replaces the default', () => {
  assert.equal(buildPack('# The definite integral\n', { glossaryInHeadings: true }).glossaryHits.length, 1);
  assert.equal(buildPack('A *definite* integral and a definite $x$ integral.\n').glossaryHits.length, 0);
  const custom = buildPack('A flux and a limit.\n', { lexicon: [{ id: 'flux', term: 'flux', variants: [], definition: 'Flow per area.', domain: 'physics' }] });
  assert.deepEqual(custom.glossary.map((g) => [g.term, g.definition]), [['flux', 'Flow per area.']]);
});
