import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPack } from './pack.ts';
import { renderMain } from './render.ts';
import { scanPack } from './packScan.ts';
import { MAX_ADDED_STEPS, NO_EDITS, applyStepEdits, checklistText } from './stepEdits.ts';

const MD = '# Lab 3\n\nSubmit the report by Friday at 5 p.m. Calculators are not permitted. Show all work without a calculator.';
const doc = buildPack(MD);
const scanMain = (html: string): string[] => scanPack(`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'"></head><body><main>${html}</main><div id="cp-live"></div></body>`)
  .findings.map((f) => `${f.rule}: ${f.excerpt}`);

test('no edits returns the same document, so an unedited export is byte-identical', () => {
  assert.equal(applyStepEdits(doc, NO_EDITS), doc);
  assert.equal(applyStepEdits(doc, { exclude: ['not a step'], rewrite: [['also not a step', 'x'], [doc.prompt.steps[0]!.text, '   ']], add: ['', '  '] }), doc);
});

test('excluding a step drops it and its items, renumbers the rest, and changes the progress namespace', () => {
  const [first, second] = doc.prompt.steps;
  assert.ok(first && second);
  const out = applyStepEdits(doc, { ...NO_EDITS, exclude: [first.text] });
  assert.deepEqual(out.prompt.steps.map((s) => s.id), doc.prompt.steps.slice(1).map((_, i) => `t${i + 1}`));
  assert.equal(out.prompt.steps[0]?.text, second.text);
  assert.ok(out.prompt.items.every((it) => !first.itemIds.includes(it.id)));
  assert.notEqual(out.packId, doc.packId);
  assert.equal(out.stats.actions + out.stats.constraints + out.stats.deadlines, out.prompt.items.length);
  assert.equal(doc.prompt.steps.length, 3, 'the input is never mutated');
});

test('rewording keeps categories and "when"; added steps are Do: rows with no sentence', () => {
  const st = doc.prompt.steps[0]!;
  const out = applyStepEdits(doc, { exclude: [], rewrite: [[st.text, '  Upload the report\nby Friday.  ']], add: ['Bring safety goggles.'] });
  const [edited] = out.prompt.steps;
  assert.equal(edited?.text, 'Upload the report by Friday.');
  assert.deepEqual(edited?.categories, st.categories);
  assert.equal(edited?.when, st.when);
  const custom = out.prompt.steps[out.prompt.steps.length - 1];
  assert.deepEqual(custom, { id: `t${doc.prompt.steps.length + 1}`, sentenceId: null, itemIds: [], categories: ['action'], text: 'Bring safety goggles.', when: null });
});

test('added steps are cleaned and capped', () => {
  const out = applyStepEdits(doc, { ...NO_EDITS, add: [...Array.from({ length: 80 }, (_, i) => `Step ${i}`), 'x'.repeat(900)] });
  assert.equal(out.prompt.steps.length, doc.prompt.steps.length + MAX_ADDED_STEPS);
  assert.ok(out.prompt.steps.every((s) => s.text.length <= 300));
});

test('a custom step renders without any link, and the page still scans clean (no dangling #sN)', () => {
  const out = applyStepEdits(doc, { exclude: [doc.prompt.steps[1]!.text], rewrite: [], add: ['Bring <b>goggles</b> & a "lab coat".'] });
  const html = renderMain(out);
  const id = out.prompt.steps[out.prompt.steps.length - 1]!.id;
  assert.ok(html.includes(`<li id="${id}" value="${id.slice(1)}" data-cp-kinds="action"><input type="checkbox" id="${id}-c" data-cp-act="step-check">`
    + `<label for="${id}-c"><b class="cp-k">Do:</b> Bring &lt;b&gt;goggles&lt;/b&gt; &amp; a &quot;lab coat&quot;.</label></li>`), html);
  assert.equal(html.split('class="cp-go"').length - 1, out.prompt.steps.length - 1, 'only sourced steps link to the text');
  assert.equal(html.split('class="cp-back"').length - 1, out.prompt.steps.length - 1, 'the excluded sentence lost its back link');
  assert.deepEqual(scanMain(html), []);
});

test('the plain-text checklist lists every step with its prefixes and "when"', () => {
  const out = applyStepEdits(doc, { ...NO_EDITS, add: ['Bring goggles.'] });
  const text = checklistText(out);
  const lines = text.split('\n');
  assert.equal(lines[0], 'Checklist: Lab 3');
  assert.equal(lines.length, 2 + out.prompt.steps.length);
  assert.ok(lines.some((l) => /^1\. \[ \] Do: .*\(Due: by Friday at 5 p\.m\.\)$/.test(l)), text);
  assert.equal(lines[lines.length - 1], `${out.prompt.steps.length}. [ ] Do: Bring goggles.`);
  assert.equal(checklistText(buildPack('# Empty\n\nWater boils.')), 'Checklist: Empty\n\n(no steps found)');
});

test('applied to a real sample, rendering stays deterministic and clean', () => {
  const sample = buildPack(readFileSync(new URL('../samples/calculus_pset.md', import.meta.url), 'utf8'));
  const edits = { exclude: [sample.prompt.steps[2]!.text], rewrite: [[sample.prompt.steps[0]!.text, 'Upload one PDF.'] as const], add: ['Ask about Problem 3 at office hours.'] };
  const a = renderMain(applyStepEdits(sample, edits));
  assert.equal(a, renderMain(applyStepEdits(sample, edits)));
  assert.deepEqual(scanMain(a), []);
});
