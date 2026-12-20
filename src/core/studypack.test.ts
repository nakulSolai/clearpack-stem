/**
 * Phase 4A study-pack features: self-check cards, jargon disclosures, the two-way checklist, the static glossary
 * and the page order. Markup is asserted directly; every compiled pack also goes through the pack scanner.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { CardBlock, PackDocument } from './types.ts';
import { parseMarkdown } from './markdown.ts';
import { allSentences, buildPack } from './pack.ts';
import { renderMain, STEP_LABEL } from './render.ts';
import { scanPack } from './packScan.ts';

const sample = (name: string): string => readFileSync(new URL(`../samples/${name}.md`, import.meta.url), 'utf8');
const count = (hay: string, needle: string): number => hay.split(needle).length - 1;
const headings = (html: string): number[] => [...html.matchAll(/<h([1-6])[ >]/g)].map((m) => Number(m[1]));
/** The pack scanner on a bare <main> (no shell): only the markup rules can fire. */
const markupFindings = (html: string): string[] => scanPack(`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'"></head><body><main>${html}</main><div id="cp-live"></div></body>`)
  .findings.map((f) => `${f.rule}: ${f.excerpt}`);

// ── self-check cards ──

test('a card parses into a question and a body of blocks', () => {
  const md = parseMarkdown('Intro.\n\n:::check What is $2 + 2$?\nIt is **4**.\n\n- because two pairs\n\n$$2 + 2 = 4$$\n:::\n\nAfter.');
  assert.deepEqual(md.warnings, []);
  assert.deepEqual(md.blocks.map((b) => b.kind), ['paragraph', 'card', 'paragraph']);
  const card = md.blocks[1];
  assert.ok(card?.kind === 'card');
  assert.deepEqual(card.question.map((r) => r.kind), ['text', 'math', 'text']);
  assert.deepEqual(card.body.map((b) => b.kind), ['paragraph', 'list', 'math']);
});

test('an unclosed card keeps its first line as visible text and warns; nothing is lost', () => {
  const md = parseMarkdown(':::check Where is the end?\nThe answer.\n\nMore text.');
  assert.deepEqual(md.warnings.map((w) => w.code), ['md-unclosed-card']);
  assert.deepEqual(md.blocks.map((b) => b.kind), ['paragraph', 'paragraph', 'paragraph']);
  const first = md.blocks[0];
  assert.ok(first?.kind === 'paragraph' && first.runs[0]?.kind === 'text' && first.runs[0].text === ':::check Where is the end?');
});

test('cards do not nest, headings inside stay text, and ":::check" needs a space or end of line', () => {
  const nested = parseMarkdown(':::check Outer?\n:::check Inner?\nAnswer.\n:::');
  assert.deepEqual(nested.blocks.map((b) => b.kind), ['paragraph', 'card'], 'the outer opener had no close of its own');
  assert.deepEqual(nested.warnings.map((w) => w.code), ['md-unclosed-card']);
  const heading = parseMarkdown(':::check Q?\n## Not a heading\n:::');
  const card = heading.blocks[0];
  assert.ok(card?.kind === 'card' && card.body[0]?.kind === 'paragraph');
  assert.deepEqual(parseMarkdown(':::checkmate\n:::').blocks.map((b) => b.kind), ['paragraph']);
  assert.deepEqual(parseMarkdown('A paragraph line\n:::check Q?\nA.\n:::').blocks.map((b) => b.kind), ['paragraph', 'card'], 'an opener ends a paragraph');
});

test('card text never becomes a sentence, a checklist step or a glossary term, and never shifts sentence ids', () => {
  const card = ':::check Submit your answer by Friday at 5 p.m.?\nYou must synthesize the limit. Submit it by Monday.\n:::';
  const plain = 'Solve the equation and submit your work by Friday at 5 p.m. Then rest.';
  const without = buildPack(`# T\n\n${plain}\n\nLast line.`);
  const withCard = buildPack(`# T\n\n${card}\n\n${plain}\n\n${card}\n\nLast line.`);
  assert.deepEqual(allSentences(withCard).map((s) => [s.id, s.plain]), allSentences(without).map((s) => [s.id, s.plain]));
  assert.deepEqual(withCard.prompt.steps.map((s) => s.sentenceId), without.prompt.steps.map((s) => s.sentenceId));
  assert.equal(withCard.glossaryHits.length, without.glossaryHits.length);
  assert.equal(withCard.stats.sentences, without.stats.sentences);
});

test('card math is parsed like any other (ids in order, warnings kept)', () => {
  const doc = buildPack('Before $a$.\n\n:::check Is $\\frac{1}{2}$ a half?\nYes: $$\\frac{1}{2} = 0.5$$\n\nBad: $\\frac{x$\n:::\n\nAfter $b$.');
  assert.deepEqual(doc.math.map((m) => m.id), ['m1', 'm2', 'm3', 'm4', 'm5']);
  assert.deepEqual(doc.warnings.map((w) => w.mathId), ['m4']);
});

test('a card renders as a native <details>: summary = question, then the answer; no sentence spans or term buttons', () => {
  const html = renderMain(buildPack('# T\n\n:::check What is the derivative of $x^2$?\nIt is $2x$. Synthesize it.\n:::'));
  assert.ok(html.includes('<details class="cp-card"><summary><b class="cp-k">Self-check:</b> What is the derivative of <span class="cp-im">'), html);
  assert.ok(html.includes('</summary><div class="cp-ans"><p>It is <span class="cp-im">'));
  const cardHtml = html.slice(html.indexOf('<details class="cp-card">'));
  assert.ok(!cardHtml.includes('class="cp-s"') && !cardHtml.includes('data-cp-act="term"'));
  assert.deepEqual(markupFindings(html), []);
  const bare = renderMain(buildPack(':::check\nAnswer only.\n:::'));
  assert.ok(bare.includes('<summary><b class="cp-k">Self-check</b></summary>'));
});

test('the OER sample ends with three self-check cards and keeps its 30 labeled sentences', () => {
  const doc = buildPack(sample('oer_chapter'));
  assert.equal(doc.blocks.filter((b): b is CardBlock => b.kind === 'card').length, 3);
  assert.equal(allSentences(doc).length, 30);
  assert.deepEqual(doc.warnings, []);
});

// ── jargon disclosures and glossary ──

const TERMS = '# Lab\n\nSynthesize the results, then synthesize them again. Report the uncertainty.';

test('a term\'s first use is a disclosure button with a hidden definition; later uses are plain text', () => {
  const doc = buildPack(TERMS);
  const html = renderMain(doc);
  const first = doc.glossaryHits.find((h) => h.first);
  assert.ok(first);
  assert.ok(html.includes(`<button type="button" class="cp-term" aria-expanded="false" aria-controls="${first.id}-def" data-cp-act="term">Synthesize</button>`
    + `<span class="cp-def" id="${first.id}-def" hidden><b>synthesize:</b> `), html);
  assert.equal(count(html, 'data-cp-act="term"'), doc.glossary.length, 'one button per glossary entry');
  assert.ok(html.includes(', then synthesize them again.'), 'the second use stays plain');
  assert.deepEqual(markupFindings(html), []);
});

test('term buttons never sit inside headings, labels or links', () => {
  for (const name of ['calculus_pset', 'physics_lab', 'oer_chapter']) {
    const html = renderMain(buildPack(sample(name), { glossaryInHeadings: true }));
    for (const [open, close] of [['<h', '</h'], ['<label', '</label>'], ['<a ', '</a>'], ['<summary', '</summary>']] as const) {
      for (const part of html.split(open).slice(1)) {
        const inside = part.slice(0, part.indexOf(close));
        assert.ok(!inside.includes('<button'), `${name}: a button inside ${open}…${close}`);
      }
    }
  }
});

test('the static glossary lists every term once as a definition list', () => {
  const doc = buildPack(TERMS);
  const html = renderMain(doc);
  assert.ok(html.endsWith('</dl></section>'));
  assert.ok(html.includes('<section aria-labelledby="cp-glossary-h"><h2 id="cp-glossary-h">Glossary</h2><dl id="cp-glossary"><dt>synthesize</dt><dd>'));
  assert.equal(count(html, '<dt>'), doc.glossary.length);
  assert.ok(!renderMain(buildPack('# Plain\n\nNothing special here.')).includes('cp-glossary'), 'no glossary without terms');
});

// ── checklist ──

function checklist(doc: PackDocument): string {
  const html = renderMain(doc);
  return html.slice(html.indexOf('<section id="cp-steps"'), html.indexOf('</section>') + 10);
}

test('the checklist has one row per step with visible Do/Rule/Due prefixes and the verbatim "when"', () => {
  const doc = buildPack(sample('calculus_pset'));
  const steps = checklist(doc);
  assert.ok(steps.startsWith(`<section id="cp-steps" aria-labelledby="cp-steps-h" data-cp-pack="${doc.packId}"><h2 id="cp-steps-h">Checklist</h2>`));
  assert.ok(steps.includes(`<p id="cp-steps-progress">0 of ${doc.prompt.steps.length} steps done.</p>`));
  assert.ok(steps.includes('<p id="cp-store-note" class="cp-warn" hidden>Progress cannot be saved in this browser.</p>'));
  assert.ok(steps.includes('<button type="button" data-cp-act="one-step" aria-pressed="false">One step at a time</button>'));
  assert.ok(steps.includes('data-cp-act="step-prev"') && steps.includes('data-cp-act="step-next"'));
  assert.equal(count(steps, 'data-cp-act="step-check"'), doc.prompt.steps.length);
  for (const st of doc.prompt.steps) {
    assert.ok(steps.includes(`<li id="${st.id}" value="${st.id.slice(1)}" data-cp-kinds="${st.categories.join(' ')}" data-cp-src="${st.sentenceId}">`
      + `<input type="checkbox" id="${st.id}-c" data-cp-act="step-check"><label for="${st.id}-c">`), st.id);
    assert.ok(steps.includes(`<a class="cp-go" href="#${st.sentenceId}">Show in text</a></li>`), st.id);
    if (st.categories.includes('action')) assert.ok(steps.includes(`<label for="${st.id}-c"><b class="cp-k">${STEP_LABEL.action}</b>`), st.id);
    if (st.when !== null) assert.ok(steps.includes(`<span class="cp-due"><b class="cp-k">Due:</b> ${st.when}</span>`), st.id);
  }
  assert.ok(doc.prompt.steps.some((st) => st.when !== null), 'the sample has deadlines to show');
});

test('links go both ways: each step to its sentence, each step sentence back to its step', () => {
  const doc = buildPack(sample('physics_lab'));
  const html = renderMain(doc);
  for (const st of doc.prompt.steps) {
    assert.ok(html.includes(`href="#${st.sentenceId}"`), st.id);
    const sentence = html.slice(html.indexOf(`<span id="${st.sentenceId}" class="cp-s"`));
    assert.ok(sentence.includes(`<a class="cp-back" href="#${st.id}">Step ${st.id.slice(1)}</a></span>`), String(st.sentenceId));
  }
  assert.equal(count(html, 'class="cp-back"'), doc.prompt.steps.length);
  assert.deepEqual(markupFindings(html), []);
});

test('page order: title, checklist, "Full text", the document one level lower, then the glossary', () => {
  const html = renderMain(buildPack('# Title\n\nIntro text.\n\n## Part A\n\nSubmit the report by Friday at 5 p.m.\n\n### Detail\n\nSynthesize it.'));
  const order = ['<h1>', 'id="cp-steps"', '<h2 id="cp-doc-h">Full text</h2>', 'Intro text.', '<h3>', '<h4>', 'id="cp-glossary"'];
  const at = order.map((s) => html.indexOf(s));
  assert.ok(at.every((n, i) => n >= 0 && (i === 0 || n > (at[i - 1] ?? 0))), JSON.stringify(at));
  const levels = headings(html);
  assert.equal(levels[0], 1);
  for (let i = 1; i < levels.length; i++) assert.ok((levels[i] ?? 0) <= (levels[i - 1] ?? 0) + 1, `heading levels skip: ${levels.join(',')}`);
  // No steps: no checklist, no "Full text", and headings start right under the title.
  const plain = renderMain(buildPack('# Title\n\n## Part A\n\nWater boils at 100 degrees.'));
  assert.ok(!plain.includes('cp-steps') && !plain.includes('cp-doc-h'));
  assert.deepEqual(headings(plain), [1, 2]);
});
