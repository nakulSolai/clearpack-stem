import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MathExpression } from './types.ts';
import { buildPack } from './pack.ts';
import { renderMathML } from './mathml.ts';
import { renderEquation, renderInlineMath, renderMain, renderSentence, TREE_LABEL_MAX } from './render.ts';
import { scanPack } from './packScan.ts';
import { walkMath } from './mathTree.ts';

const SPEC = '$$x = \\frac{-b + \\sqrt{b^2 - 4ac}}{2a}$$';
const SPEC_SPEECH = 'x equals fraction, numerator: negative b plus square root of b squared minus 4 a c, end root; '
  + 'denominator: 2 a; end fraction';
const main = (md: string, title?: string): string => renderMain(buildPack(md, title === undefined ? {} : { title }));
const headings = (html: string): string[] => [...html.matchAll(/<h([1-6])>/g)].map((m) => `h${m[1]}`);
const firstMath = (md: string): MathExpression => {
  const m = buildPack(md).math[0];
  assert.ok(m);
  return m;
};
/** Scans <main> inside a minimal valid shell, so only the rendered content can produce findings. */
function scanMain(html: string): string[] {
  const page = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'"></head>`
    + `<body><main id="main">${html}</main><div id="cp-live"></div></body></html>`;
  return scanPack(page).findings.map((f) => `${f.rule}: ${f.excerpt}`);
}

test('the title is the single h1; a first heading used as the title is not repeated', () => {
  const html = main('# Quadratics\n\nIntro.\n\n## Part A\n\nText.\n');
  assert.ok(html.startsWith('<h1><span id="s1" class="cp-s" tabindex="-1">Quadratics</span></h1><p>'));
  assert.equal(html.split('Quadratics').length - 1, 1);
  assert.deepEqual(headings(html), ['h1', 'h2']);

  const given = main('# Quadratics\n\nIntro.\n', 'My Pack');
  assert.ok(given.startsWith('<h1>My Pack</h1><h2><span id="s1"'));
  assert.equal(main('Just text.'), '<h1>Study Pack</h1><p><span id="s1" class="cp-s" tabindex="-1">Just text.</span></p>');
});

test('heading levels shift under the h1 and never skip', () => {
  assert.deepEqual(headings(main('# T\n\n### Deep\n\n###### Deeper\n\n## Back\n\n#### Under back\n')),
    ['h1', 'h2', 'h3', 'h2', 'h3']);
  assert.deepEqual(headings(main('Intro.\n\n# A\n\n# B\n\n## B.1\n', 'Doc')), ['h1', 'h2', 'h2', 'h3']);
  assert.deepEqual(headings(main('# T\n\n' + ['#', '##', '###', '####', '#####', '######', '######'].map((h, i) => `${h} L${i}`).join('\n\n'))),
    ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h6', 'h6']);
});

test('paragraphs and list items are sentence spans; emphasis becomes strong/em', () => {
  const html = main('Para **bold** and *it*. Two.\n\n3. Three. More.\n4. Four\n\n- dot\n\n---\n', 'T');
  assert.ok(html.includes('<p><span id="s1" class="cp-s" tabindex="-1">Para <strong>bold</strong> and <em>it</em>.</span> '
    + '<span id="s2" class="cp-s" tabindex="-1">Two.</span></p>'));
  assert.ok(html.includes('<ol start="3"><li><span id="s3" class="cp-s" tabindex="-1">Three.</span> '
    + '<span id="s4" class="cp-s" tabindex="-1">More.</span></li><li><span id="s5" class="cp-s" tabindex="-1">Four</span></li></ol>'));
  assert.ok(html.includes('<ul><li><span id="s6" class="cp-s" tabindex="-1">dot</span></li></ul><hr>'));
  assert.ok(main('1. one\n2. two\n').includes('<ol><li>'));
});

test('inline math: aria-hidden MathML plus one spoken reading', () => {
  const m = firstMath('Solve $x^2 = 4$ now.');
  assert.equal(renderInlineMath(m), '<span class="cp-im"><math display="inline" aria-hidden="true">'
    + '<mrow data-cp-n="m1"><msup data-cp-n="m1-0"><mi data-cp-n="m1-0-0">x</mi><mn data-cp-n="m1-0-1">2</mn></msup>'
    + '<mo data-cp-n="m1-1">=</mo><mn data-cp-n="m1-2">4</mn></mrow></math><span class="cp-sr">x squared equals 4</span></span>');
});

test('the spec equation: hidden caption + MathML, then the keyboard tree outline, no warning', () => {
  const m = firstMath(SPEC);
  const html = renderEquation(m, 1);
  // The caption line holds the tree's name (first span) and the breadcrumb runtime.ts fills in (second span).
  assert.ok(html.startsWith('<div class="cp-eq"><p class="cp-eq-cap" aria-hidden="true"><span id="m1-cap">Equation 1</span><span class="cp-crumb"></span></p>'
    + '<div class="cp-scroll"><div class="cp-dm"><math display="block" aria-hidden="true"><mrow data-cp-n="m1">'), html.slice(0, 300));
  assert.ok(html.includes('<mfrac data-cp-n="m1-2">'));
  assert.ok(html.includes('<msqrt data-cp-n="m1-2-0-2">'));
  // the tree is named by the caption; the root item is the one tab stop and reads the whole equation
  assert.ok(html.includes(`<ul class="cp-tree" role="tree" aria-labelledby="m1-cap"><li role="treeitem" id="m1" tabindex="0" aria-labelledby="m1-l" data-cp-p="equation" aria-expanded="false"><span class="cp-ti" id="m1-l">${SPEC_SPEECH}</span><ul role="group">`), html);
  assert.equal(html.split('tabindex="0"').length - 1, 1);
  assert.ok(html.includes('<li role="treeitem" id="m1-2-0" tabindex="-1" aria-labelledby="m1-2-0-l" data-cp-p="numerator" aria-expanded="false"><span class="cp-ti" id="m1-2-0-l">numerator: negative b plus square root of b squared minus 4 a c, end root</span>'));
  // a leaf has no aria-expanded
  assert.ok(html.includes('<li role="treeitem" id="m1-2-0-1" tabindex="-1" aria-labelledby="m1-2-0-1-l" data-cp-p="plus"><span class="cp-ti" id="m1-2-0-1-l">plus</span></li>'));
  assert.ok(!html.includes('cp-warn'));
  assert.ok(!html.includes('class="cp-sr"'), 'the tree root replaces the hidden reading');
  // Every node is drawn by exactly one MathML element and listed by exactly one treeitem.
  const ids: string[] = [];
  walkMath(m.root, (n) => { ids.push(n.id); });
  for (const id of ids) {
    assert.equal(html.split(`data-cp-n="${id}"`).length - 1, 1, id);
    assert.equal(html.split(`role="treeitem" id="${id}"`).length - 1, 1, id);
  }
  // A clean equation ends with its LaTeX source, collapsed and escaped.
  assert.ok(html.endsWith('<details class="cp-src"><summary>LaTeX source</summary><code>x = \\frac{-b + \\sqrt{b^2 - 4ac}}{2a}</code></details></div>'), html.slice(-200));
  assert.deepEqual(scanMain(html), []);
});

test('long interior labels shorten to part and kind; the root keeps the full reading', () => {
  const long = '\\frac{' + Array.from({ length: 12 }, (_, i) => `x_{${i + 1}}`).join(' + ') + '}{2}';
  const m = firstMath(`$$${long}$$`);
  const html = renderEquation(m, 1);
  assert.ok(html.includes('<span class="cp-ti" id="m1-0-l">numerator: sum of 12 terms</span>'), html);
  assert.ok(html.includes(`<span class="cp-ti" id="m1-l">${m.speech}</span>`));
  assert.ok(m.speech.length > TREE_LABEL_MAX);
});

test('the keyboard help note appears once, before the first explorable equation', () => {
  const html = main('Intro.\n\n$$\\frac{a+b$$\n\n$$x = 1$$\n\n$$y = 2$$', 'T');
  assert.equal(html.split('id="cp-help-math"').length - 1, 1);
  // not before the broken equation (it has no tree), but right before the first working one
  const broken = html.indexOf('Typed as: <code>\\frac{a+b</code>');
  assert.ok(broken > 0, 'the broken equation is in the page');
  assert.ok(html.indexOf('cp-help-math') > broken);
  assert.ok(html.indexOf('cp-help-math') < html.indexOf('role="tree"'));
  assert.equal(main('No math here.', 'T').includes('cp-help-math'), false);
});

test('MathML covers every node kind with well-formed elements', () => {
  const cases: [string, string][] = [
    ['\\sqrt[3]{x}', '<mroot data-cp-n="m1"><mi data-cp-n="m1-1">x</mi><mn data-cp-n="m1-0">3</mn></mroot>'],
    ['x_1^2', '<msubsup data-cp-n="m1">'],
    ['a_n', '<msub data-cp-n="m1">'],
    ['\\sum_{n=1}^{\\infty} n', '<munderover><mo>∑</mo>'],
    ['\\int_{0}^{2} x dx', '<msubsup><mo>∫</mo>'],
    ['\\lim_{x \\to 2} x', '<munder><mi>lim</mi>'],
    ['\\sin^2 x', '<msup><mi>sin</mi><mn data-cp-n="m1-0">2</mn></msup><mo>\u2061</mo>'],
    ['(a + b)', '<mo>(</mo>'],
    ['-x', '<mo form="prefix">\u2212</mo>'],
    ['\\text{ a b }', '<mtext data-cp-n="m1">\u00a0a b\u00a0</mtext>'],
    ['\\frac{a+b', '<merror data-cp-n="m1"><mtext>\\frac{a+b</mtext></merror>'],
    ['\\vec{F}', '<mover accent="true" data-cp-n="m1"><mi data-cp-n="m1-0">F</mi><mo>\u2192</mo></mover>'],
    ['\\bar{x}', '<mover accent="true" data-cp-n="m1"><mi data-cp-n="m1-0">x</mi><mo>\u00AF</mo></mover>'],
    ['\\log_2 x', '<msub><mi>log</mi><mn data-cp-n="m1-0">2</mn></msub><mo>\u2061</mo>'],
    ['0^+', '<msup data-cp-n="m1"><mn data-cp-n="m1-0">0</mn><mo data-cp-n="m1-1">+</mo></msup>'],
  ];
  for (const [src, expected] of cases) {
    const html = renderMathML(firstMath(`$$${src}$$`));
    assert.ok(html.includes(expected), `${src}: ${html}`);
    assert.deepEqual(scanMain(html), [], src);
  }
});

test('broken math shows a visible plain-language warning with the typed LaTeX, escaped', () => {
  const m = firstMath('$$\\frac{a<b$$');
  const html = renderEquation(m, 2);
  assert.ok(html.includes('<p class="cp-eq-cap">Equation 2</p>'), 'a broken equation has no tree, so its caption is plain text');
  assert.ok(!html.includes('role="tree"'));
  assert.ok(html.includes('<merror data-cp-n="m1"><mtext>\\frac{a&lt;b</mtext></merror>'));
  assert.ok(/<p class="cp-warn cp-mw">Math warning: [^<]+ Typed as: <code>\\frac\{a&lt;b<\/code><\/p><\/div>$/.test(html), html);
  const inline = main('Bad $\\foo{x}$ here.', 'T');
  assert.ok(inline.includes('</math></span> <span class="cp-warn cp-mw">Math warning: The command \\foo is not supported yet'));
});

/** Drops each collapsed <ul role="group"> subtree (display:none until its parent is expanded). */
function dropCollapsedGroups(html: string): string {
  let out = '';
  let depth = 0;
  for (const piece of html.split(/(<ul role="group">|<\/ul>)/)) {
    if (piece === '<ul role="group">') depth++;
    else if (piece === '</ul>' && depth > 0) depth--;
    else if (depth === 0) out += piece;
  }
  return out;
}

/** Text a screen reader reaches on load: drops collapsed tree groups and aria-hidden subtrees, then all tags. */
const spokenText = (html: string): string => dropCollapsedGroups(html)
  .replace(/<p[^>]*aria-hidden="true">[\s\S]*?<\/p>/g, ' ')
  .replace(/<math[^>]*aria-hidden="true">[\s\S]*?<\/math>/g, ' ')
  .replace(/<code aria-hidden="true">[\s\S]*?<\/code>/g, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const count = (hay: string, needle: string): number => hay.split(needle).length - 1;

test('broken math reads its typed LaTeX exactly once', () => {
  // Whole-expression fallback: no hidden reading; the visible warning carries the LaTeX.
  const whole = renderEquation(firstMath('$$\\frac{a+b$$'), 1);
  assert.ok(!whole.includes('class="cp-sr"'), whole);
  assert.equal(count(spokenText(whole), '\\frac{a+b'), 1);
  const inline = main('Bad $\\foo{x}$ here.', 'T');
  assert.ok(inline.includes('<span class="cp-im"><math display="inline" aria-hidden="true"><merror data-cp-n="m1"><mtext>\\foo{x}</mtext></merror></math></span>'));
  assert.equal(count(spokenText(inline), '\\foo{x}'), 1);
  // Local fallback: the reading keeps the rest of the tree, so the warning's copy is hidden instead.
  const local = renderEquation(firstMath('$$y = \\foo{x} + 1$$'), 1);
  assert.ok(local.includes('<span class="cp-ti" id="m1-l">y equals unsupported math, shown as typed: \\foo{x}, end unsupported math plus 1</span>'));
  assert.ok(local.includes('Typed as: <code aria-hidden="true">y = \\foo{x} + 1</code>'));
  assert.equal(count(spokenText(local), '\\foo{x}'), 1);
  const localInline = main('See $a + \\foo{b}$ now.', 'T');
  assert.equal(count(spokenText(localInline), '\\foo{b}'), 1);
  for (const html of [whole, local, inline, localInline]) assert.deepEqual(scanMain(html), []);
});

test('a title heading after intro text is the h1, rendered once in place', () => {
  for (const md of ['Intro para.\n\n# Title\n\nBody.', '---\n\n# Title\n\nBody.']) {
    const html = main(md);
    assert.equal(count(html, 'Title'), 1, html);
    assert.deepEqual(headings(html), ['h1']);
    assert.ok(html.includes('<h1><span id="s') && html.includes('Title</span></h1><p>'), html);
  }
  assert.equal(main('Intro para.\n\n# Title\n\nBody.'), '<p><span id="s1" class="cp-s" tabindex="-1">Intro para.</span></p>'
    + '<h1><span id="s2" class="cp-s" tabindex="-1">Title</span></h1><p><span id="s3" class="cp-s" tabindex="-1">Body.</span></p>');
  // Later headings still nest under the h1, and a title option that matches no heading keeps the synthetic h1.
  assert.deepEqual(headings(main('Banner.\n\n## T\n\n### Sub\n\n## Next\n')), ['h1', 'h2', 'h2']);
  assert.deepEqual(headings(main('Banner.\n\n# T\n', 'Other')), ['h1', 'h2']);
});

test('injected text is escaped in every position', () => {
  const md = [
    '# <script>alert(1)</script> & "Title"',
    '## <img src=x onerror=alert(1)>',
    'Para <b onclick="x">bold</b> & \'q\' </main> <!-- open',
    '- item <svg onload=alert(1)>',
    'Math text $\\text{</script><b>"&\'}$ inline.',
    '$$\\frac{<script>$$',
  ].join('\n\n');
  const doc = buildPack(md);
  const html = renderMain(doc);
  for (const raw of ['<script', '<img', '<svg', '<b', '</main>', '<!--', 'onclick="', '"Title"']) {
    assert.ok(!html.includes(raw), `${raw} leaked`);
  }
  assert.ok(html.includes('<h1><span id="s1" class="cp-s" tabindex="-1">&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Title&quot;</span></h1>'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('Para &lt;b onclick=&quot;x&quot;&gt;bold&lt;/b&gt; &amp; &#39;q&#39; &lt;/main&gt; &lt;!-- open'));
  assert.ok(html.includes('item &lt;svg onload=alert(1)&gt;'));
  assert.ok(html.includes('<mtext data-cp-n="m1">&lt;/script&gt;&lt;b&gt;&quot;&amp;&#39;</mtext>'));
  assert.ok(html.includes('<span class="cp-sr">&lt;/script&gt;&lt;b&gt;&quot;&amp;&#39;</span>'));
  assert.ok(html.includes('<code>\\frac{&lt;script&gt;</code>'));
  assert.deepEqual(scanMain(html), []);
});

test('renderSentence gives the exact sentence span used inside renderMain', () => {
  const doc = buildPack('# T\n\nOne $y$. Two.\n');
  const s = doc.blocks[1];
  assert.equal(s?.kind, 'paragraph');
  const expected = '<span id="s2" class="cp-s" tabindex="-1">One <span class="cp-im"><math display="inline" aria-hidden="true">'
    + '<mi data-cp-n="m1">y</mi></math><span class="cp-sr">y</span></span>.</span>';
  if (s?.kind === 'paragraph' && s.sentences[0]) assert.equal(renderSentence(doc, s.sentences[0]), expected);
  assert.ok(renderMain(doc).includes(expected + ' <span id="s3"'));
});

test('rendered samples have unique ids, hidden math and no external references', () => {
  for (const md of ['# A\n\n$a$ and $$b$$ mid.\n\n$$c$$\n\n- $d$\n', SPEC, '']) {
    assert.deepEqual(scanMain(main(md)), [], md);
  }
});
