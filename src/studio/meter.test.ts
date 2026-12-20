import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ViewerAssets } from '../core/types.ts';
import { exportPack } from '../core/compiler.ts';
import { scanPack } from '../core/packScan.ts';
import { parseMath } from '../core/mathTree.ts';
import { buildPack } from '../core/pack.ts';
import { baselineSentence, buildMeter, formatBytes, formatPercent, parseBaseline } from './meter.ts';
import { comparisons, flatReading } from './compare.ts';

const ASSETS: ViewerAssets = { js: 'void 0;', css: 'body{margin:0}', jsSha256: 'AAAA', cssSha256: 'BBBB', buildId: 'test' };

test('the meter parts add up to the exported file, measured against the 100 KB target', () => {
  const result = exportPack('# T\n\nSubmit the report by Friday at 5 p.m.', ASSETS);
  const m = buildMeter(result, scanPack(result.html), null);
  assert.equal(m.packBytes, result.size.totalBytes);
  assert.equal(m.parts.reduce((n, p) => n + p.bytes, 0), m.packBytes);
  assert.deepEqual(m.parts.map((p) => p.name), ['content', 'reading tools (JS)', 'styles', 'page shell']);
  assert.equal(m.targetBytes, 100_000);
  for (const p of m.parts) assert.equal(p.pctOfTarget, (p.bytes / 100_000) * 100);
  assert.deepEqual(m.staticCheck, { externalRefs: 0 });
  assert.equal(m.baseline, null);
  assert.equal(m.packToBaselineRatio, null);
  assert.equal(baselineSentence(m), null, 'no baseline, no comparison');
});

test('the static check counts external references only', () => {
  const result = exportPack('# T\n\nText.', ASSETS);
  const leaky = result.html.replace('</head>', '<link rel="stylesheet" href="https://cdn.example/x.css"><script src="https://cdn.example/x.js"></script></head>');
  assert.equal(buildMeter(result, scanPack(leaky), null).staticCheck.externalRefs, 2);
});

test('a baseline is used only when complete and sane; nothing is invented', () => {
  const ok = { label: 'Course page', bytes: '2,456,789', measuredOn: '2026-12-20', method: 'DevTools Network, transferred, cache disabled' };
  assert.deepEqual(parseBaseline(ok), { label: 'Course page', bytes: 2456789, measuredOn: '2026-12-20', method: 'DevTools Network, transferred, cache disabled' });
  for (const bad of [{ ...ok, label: ' ' }, { ...ok, bytes: '' }, { ...ok, bytes: '12.5' }, { ...ok, bytes: '-3' }, { ...ok, bytes: '0' },
    { ...ok, bytes: '1e6' }, { ...ok, measuredOn: '' }, { ...ok, method: '' }, { ...ok, bytes: '999999999999' }]) {
    assert.equal(parseBaseline(bad), null, JSON.stringify(bad));
  }
  const result = exportPack('# T\n\nText.', ASSETS);
  const m = buildMeter(result, scanPack(result.html), parseBaseline(ok));
  assert.ok(m.packToBaselineRatio !== null && Math.abs(m.packToBaselineRatio - result.size.totalBytes / 2456789) < 1e-12);
  assert.match(baselineSentence(m) ?? '', /^Course page \(2,456,789 B, measured 2026-12-20: DevTools Network, transferred, cache disabled\) is \d+ times the size of this pack\.$/);
});

test('formatting', () => {
  assert.equal(formatBytes(68867), '68,867 B');
  assert.equal(formatPercent(8.967), '9.0%');
  assert.equal(formatPercent(50.7), '51%');
});

test('the illustrative flat reading drops every structural boundary of the quadratic formula', () => {
  const { root } = parseMath('x = \\frac{-b + \\sqrt{b^2 - 4ac}}{2a}', 'm1');
  assert.equal(flatReading(root), 'x equals minus b plus square root b squared minus 4 a c over 2 a');
  const flatText = flatReading(root);
  for (const boundary of ['fraction', 'numerator', 'denominator', 'end root', 'end fraction']) assert.ok(!flatText.includes(boundary), boundary);
});

test('flat readings cover every node kind without throwing', () => {
  for (const src of ['\\int_0^1 x^2 \\, dx', '\\sum_{i=1}^{n} i', '\\lim_{x \\to 0} \\sin x', '\\log_2 x^3', '\\vec{v} = (a, b)', '\\sqrt[3]{x_1}', '\\text{area} \\pm 1', '\\frac{a+b', '\\foo{x}']) {
    const text = flatReading(parseMath(src, 'm1').root);
    assert.ok(text.length > 0 && !/\s{2}/.test(text), `${src}: "${text}"`);
  }
});

test('comparisons cover display equations only, with the exact shipped reading and part count', () => {
  const doc = buildPack('# T\n\nInline $a+b$ is skipped.\n\n$$x = \\frac{1}{2}$$\n\n$$\\frac{a+b$$');
  const list = comparisons(doc.math);
  assert.deepEqual(list.map((c) => c.label), ['Equation 1', 'Equation 2']);
  const [first, broken] = list;
  assert.equal(first?.after, doc.math[1]?.speech);
  assert.equal(first?.parts, doc.math[1]?.nodeCount);
  assert.equal(first?.explorable, true);
  assert.equal(broken?.explorable, false, 'a whole-expression fallback has no tree');
});
