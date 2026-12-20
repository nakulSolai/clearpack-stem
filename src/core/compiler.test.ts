import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { PackDocument, ViewerAssets } from './types.ts';
import { DEFAULT_BUDGET, SETTINGS_HTML, compilePack, exportPack, exportPackWith } from './compiler.ts';
import { buildPack } from './pack.ts';
import { scanPack } from './packScan.ts';
import { INJECTION_CASES, MALFORMED_CASES } from './testdata.ts';

const sha = (s: string): string => createHash('sha256').update(s, 'utf8').digest('base64');
function makeAssets(js: string, css: string): ViewerAssets {
  return { js, css, jsSha256: sha(js), cssSha256: sha(css), buildId: 'test' };
}
// "$&" and "$'" would be mangled by String.prototype.replace; newlines and indentation must survive.
const ASSETS = makeAssets('(()=>{var a="$&";document.documentElement.setAttribute("data-cp-js","ready")})();\n  // end',
  'body{margin:0}\n  .x::after{content:"$\'"}');
const MD = '# Quadratics\n\nSolve π ≤ 2 for 😀 and $x$.\n\nSecond paragraph with "quotes" & ampersands.\n';
const doc = (title = 'Quadratics'): PackDocument => buildPack(MD, { title });
const bytes = (s: string): number => Buffer.byteLength(s, 'utf8');

test('the shell has the exact head, landmarks, live region and footer', () => {
  const { html, usedFallback } = compilePack(doc(), ASSETS);
  assert.equal(usedFallback, false);
  assert.ok(html.startsWith('<!doctype html><html lang="en" data-cp-js="no"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'));
  assert.ok(html.includes(`<title>Quadratics</title><style>${ASSETS.css}</style><script>${ASSETS.js}</script></head>`));
  assert.ok(html.includes('<body><a class="cp-skip" href="#main">Skip to content</a>' + SETTINGS_HTML + '<main id="main" tabindex="-1">'));
  // The reading settings sit in a banner landmark above <main>, collapsed, with read-aloud off and explained.
  assert.ok(SETTINGS_HTML.startsWith('<header class="cp-top"><details class="cp-set" id="cp-set"><summary>Reading settings</summary>'));
  for (const name of ['theme', 'size', 'lh', 'motion', 'spot', 'speech']) assert.ok(SETTINGS_HTML.includes(`data-cp-set="${name}"`), name);
  assert.ok(SETTINGS_HTML.includes('data-cp-set="speech" aria-describedby="cp-speech-note"'));
  assert.ok(!SETTINGS_HTML.includes('checked'), 'every toggle starts off');
  assert.ok(html.endsWith('</main><div id="cp-live" class="cp-sr" aria-live="polite" aria-atomic="true"></div>'
    + '<footer class="cp-foot">Made with ClearPack STEM. Works offline.</footer></body></html>'));
  assert.equal(html.split('<script').length - 1, 1);
  assert.equal(html.split('<style').length - 1, 1);
});

test('the CSP pins both hashes and denies everything else', () => {
  const { html } = compilePack(doc(), ASSETS);
  assert.ok(html.includes(`content="default-src 'none'; script-src 'sha256-${ASSETS.jsSha256}'; style-src 'sha256-${ASSETS.cssSha256}'; `
    + `img-src data:; base-uri 'none'; form-action 'none'">`));
  const report = scanPack(html, sha);
  assert.deepEqual(report.findings, []);
  assert.equal(report.scriptCount, 1);
  assert.equal(report.styleCount, 1);
});

test('compiling is deterministic', () => {
  assert.equal(compilePack(doc(), ASSETS).html, compilePack(doc(), ASSETS).html);
  assert.deepEqual(exportPack(MD, ASSETS), exportPack(MD, ASSETS));
});

test('lang is validated, falling back to "en"', () => {
  const lang = (l: string): string => /<html lang="([^"]*)"/.exec(compilePack(doc(), ASSETS, { lang: l }).html)?.[1] ?? '';
  assert.equal(lang('fr-CA'), 'fr-CA');
  assert.equal(lang('zh-Hant-TW'), 'zh-Hant-TW');
  assert.equal(lang('es'), 'es');
  for (const bad of ['', 'x', 'english', 'en_US', 'en-', 'en"><script>alert(1)</script>', 'e n']) assert.equal(lang(bad), 'en', bad);
});

test('fileName is a safe slug of the title', () => {
  assert.equal(compilePack(doc('Calculus: Problem Set #3!'), ASSETS).fileName, 'clearpack-calculus-problem-set-3.html');
  assert.equal(compilePack(doc('Ünïcödé Física'), ASSETS).fileName, 'clearpack-unicode-fisica.html');
  assert.equal(compilePack(doc('!!!'), ASSETS).fileName, 'clearpack-study-pack.html');
});

test('title and attribution are escaped', () => {
  const { html } = compilePack(doc('<b>Pset</b> & "x"'), ASSETS, { attribution: 'By <i>me</i> & co' });
  assert.ok(html.includes('<title>&lt;b&gt;Pset&lt;/b&gt; &amp; &quot;x&quot;</title>'));
  assert.ok(html.includes('<footer class="cp-foot">By &lt;i&gt;me&lt;/i&gt; &amp; co</footer>'));
  assert.ok(compilePack(doc(), ASSETS, { attribution: '   ' }).html.includes('Made with ClearPack STEM. Works offline.'));
});

test('title and attribution get the same character cleanup as the Markdown', () => {
  const { html } = exportPack('x', ASSETS, { title: 'a\uD800b\u0000' }, { attribution: 'q\u0000r\n  s' });
  assert.ok(!/[\u0000\uD800]/.test(html));
  assert.ok(html.includes('<title>a\uFFFDb\uFFFD</title>'));
  assert.ok(html.includes('<h1>a\uFFFDb\uFFFD</h1>'));
  assert.ok(html.includes('<footer class="cp-foot">q\uFFFDr s</footer>'));
  // A caller-built document cannot bypass it either.
  const raw = { ...doc(), title: 'T\u0007' };
  assert.ok(compilePack(raw, ASSETS).html.includes('<title>T\uFFFD</title>'));
});

test('size accounting sums to the real UTF-8 file size', () => {
  const r = compilePack(doc(), ASSETS);
  const s = r.size;
  assert.equal(s.totalBytes, bytes(r.html));
  assert.equal(s.jsBytes, bytes(ASSETS.js));
  assert.equal(s.cssBytes, bytes(ASSETS.css));
  assert.equal(s.jsBytes + s.cssBytes + s.contentBytes + s.shellBytes, s.totalBytes);
  const main = /<main id="main" tabindex="-1">([\s\S]*)<\/main>/.exec(r.html)?.[1] ?? '';
  assert.equal(s.contentBytes, bytes(main));
  assert.equal(s.inputBytes, bytes(MD));
  assert.deepEqual(s.budget, DEFAULT_BUDGET);
  assert.equal(s.status, 'ok');
  assert.deepEqual(s.overBudgetParts, []);
});

test('budget status and warnings', () => {
  const tight = { ...DEFAULT_BUDGET, totalTarget: 100, js: 1, css: 1, shell: 1 };
  const over = compilePack(doc(), ASSETS, { budget: tight });
  assert.equal(over.size.status, 'over-target');
  assert.deepEqual(over.size.overBudgetParts, ['total', 'js', 'css', 'shell']);
  const packCodes = (ws: readonly { code: string }[]): string[] => ws.map((w) => w.code).filter((c) => c.startsWith('pack-'));
  assert.deepEqual(packCodes(over.warnings), ['pack-over-target']);

  const capped = compilePack(doc(), ASSETS, { budget: { ...tight, totalHardCap: 200 } });
  assert.equal(capped.size.status, 'over-hard-cap');
  assert.deepEqual(packCodes(capped.warnings), ['pack-over-hard-cap']);
  assert.equal(capped.warnings.find((w) => w.code === 'pack-over-hard-cap')?.severity, 'warning');
});

test('exportPack falls back to the emergency pack when the builder throws', () => {
  const raw = '# T\n\n<script>alert(1)</script> & $\\frac{a$\r\nend';
  const r = exportPackWith(() => { throw new Error('boom'); }, raw, ASSETS, { title: 'My <Pset>' });
  assert.equal(r.usedFallback, true);
  assert.deepEqual(r.warnings.map((w) => w.code), ['pack-internal-error']);
  assert.ok(r.html.includes('<pre class="cp-raw"># T\n\n&lt;script&gt;alert(1)&lt;/script&gt; &amp; $\\frac{a$\nend</pre>'));
  assert.ok(r.html.includes('<title>My &lt;Pset&gt;</title>'));
  assert.equal(r.fileName, 'clearpack-my-pset.html');
  assert.equal(r.size.totalBytes, bytes(r.html));
  assert.deepEqual(scanPack(r.html, sha).findings, []);
});

test('compilePack falls back when rendering a malformed document throws', () => {
  const broken = { ...doc(), blocks: null } as unknown as PackDocument;
  const r = compilePack(broken, ASSETS);
  assert.equal(r.usedFallback, true);
  assert.deepEqual(r.warnings.map((w) => w.code), ['pack-internal-error']);
  assert.deepEqual(scanPack(r.html, sha).findings, []);
  // A non-string title makes rendering throw; the blocks survive as escaped emergency text.
  const r2 = compilePack({ ...doc(), title: 42 } as unknown as PackDocument, ASSETS);
  assert.equal(r2.usedFallback, true);
  assert.ok(r2.html.includes('<title>Study Pack</title>'));
  assert.ok(r2.html.includes('Second paragraph with &quot;quotes&quot; &amp; ampersands.'));
});

test('unsafe or broken assets never throw and never reach the page', () => {
  const evil = makeAssets('alert(1)</script><script>alert(2)', 'body{}');
  const r = compilePack(doc(), evil);
  assert.equal(r.usedFallback, true);
  assert.ok(!r.html.includes('alert(2)'));
  assert.deepEqual(scanPack(r.html, sha).findings, []);

  const injectedHash = { ...ASSETS, jsSha256: "x' 'unsafe-inline" };
  assert.ok(!compilePack(doc(), injectedHash).html.includes('unsafe-inline'));

  const throwing = { get js(): string { throw new Error('getter'); } } as unknown as ViewerAssets;
  const t = exportPack(MD, throwing);
  assert.equal(t.usedFallback, true);
  assert.deepEqual(scanPack(t.html, sha).findings, []);
  assert.equal(compilePack(null as unknown as PackDocument, null as unknown as ViewerAssets).usedFallback, true);
});

test('every corpus input exports without throwing and scans clean', () => {
  for (const c of [...MALFORMED_CASES, ...INJECTION_CASES]) {
    const r = exportPack(c.markdown, ASSETS);
    assert.equal(r.size.totalBytes, bytes(r.html), c.name);
    assert.deepEqual(scanPack(r.html, sha).findings, [], c.name);
    assert.ok(!/<script>alert|<img src=x|<svg onload/i.test(r.html), c.name);
  }
});
