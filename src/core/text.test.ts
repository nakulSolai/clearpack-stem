import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml, utf8ByteLength, packHash, lineOf, normalizeKey, countWords,
  normalizeSource, slugify, MATH_PLACEHOLDER,
} from './text.ts';

test('escapeHtml escapes the five HTML-significant characters', () => {
  assert.equal(escapeHtml(`<a href="x" title='y'>&</a>`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  assert.equal(escapeHtml('plain π ≤ 2'), 'plain π ≤ 2');
});

test('utf8ByteLength equals Buffer.byteLength, including lone surrogates', () => {
  const cases = ['', 'abc', 'é', '€', 'π ≤ ∞', '😀', 'a😀b', '\uD800', '\uDC00', 'x\uD83Dy', '\uDBFF\uDFFF', 'mixed é€😀\uD800z'];
  for (const s of cases) assert.equal(utf8ByteLength(s), Buffer.byteLength(s, 'utf8'), JSON.stringify(s));
});

test('packHash is deterministic 8-hex FNV-1a', () => {
  assert.equal(packHash(''), '811c9dc5');
  assert.match(packHash('hello'), /^[0-9a-f]{8}$/);
  assert.equal(packHash('same input'), packHash('same input'));
  assert.notEqual(packHash('a'), packHash('b'));
});

test('lineOf counts LF lines, 1-based, clamped', () => {
  const s = 'one\ntwo\nthree';
  assert.equal(lineOf(s, 0), 1);
  assert.equal(lineOf(s, 4), 2);
  assert.equal(lineOf(s, 999), 3);
  assert.equal(lineOf(s, -5), 1);
});

test('normalizeKey and countWords', () => {
  assert.equal(normalizeKey('  Propagated   Uncertainty '), 'propagated uncertainty');
  assert.equal(countWords(`Solve ${MATH_PLACEHOLDER} for x — then stop.`), 6);
  assert.equal(countWords('   '), 0);
});

test('normalizeSource fixes line endings, placeholders, noncharacters and lone surrogates', () => {
  assert.equal(normalizeSource('a\r\nb\rc', 100).text, 'a\nb\nc');
  assert.equal(normalizeSource(`x${MATH_PLACEHOLDER}y`, 100).text, 'x\uFFFDy');
  assert.equal(normalizeSource('a\uD800b\uDC00c', 100).text, 'a\uFFFDb\uFFFDc');
  assert.equal(normalizeSource('ok😀', 100).text, 'ok😀');
  assert.equal(normalizeSource('\uFDD0\uFFFE\u0000\t\n', 100).text, '\uFFFD\uFFFD\uFFFD\t\n');
  assert.equal(normalizeSource('\uD83F\uDFFE', 100).text, '\uFFFD'); // U+1FFFE noncharacter
});

test('normalizeSource cleans text pasted from PDFs, Word and web pages', () => {
  assert.equal(normalizeSource('Sub\u200Bmit the re\u00ADport\u2060 now\uFEFF.', 100).text, 'Submit the report now.');
  assert.equal(normalizeSource('\uFB01nd the \uFB02ux, e\uFB00ort, o\uFB03ce', 100).text, 'find the flux, effort, office');
  assert.equal(normalizeSource('family \u{1F468}\u200D\u{1F469}\u200D\u{1F467} stays', 100).text, 'family \u{1F468}\u200D\u{1F469}\u200D\u{1F467} stays', 'ZWJ emoji kept');
  assert.equal(normalizeSource('11:59\u202Fp.m.\u00A0ET', 100).text, '11:59\u202Fp.m.\u00A0ET', 'visible spaces are kept');
});

test('normalizeSource truncates on a code point boundary', () => {
  const r = normalizeSource('ab😀cd', 3); // cutting at 3 would split the surrogate pair
  assert.equal(r.text, 'ab');
  assert.equal(r.truncated, true);
  assert.deepEqual(normalizeSource('abc', 3), { text: 'abc', truncated: false });
});

test('slugify produces Windows-safe file slugs', () => {
  assert.equal(slugify('CON: a/b?'), 'con-a-b');
  assert.equal(slugify('Résumé — Week 3 Problem Set!'), 'resume-week-3-problem-set');
  assert.equal(slugify('???'), 'study-pack');
  assert.equal(slugify('x'.repeat(60)).length, 40);
  assert.ok(!slugify('a'.repeat(39) + ' b').endsWith('-'));
});
