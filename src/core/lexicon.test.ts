import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LexiconEntry } from './types.ts';
import { LEXICON, compileLexicon, findTerms } from './lexicon.ts';
import { MATH_PLACEHOLDER, normalizeKey } from './text.ts';

const matcher = compileLexicon(LEXICON);
const terms = (text: string): string[] => findTerms(text, matcher).map((m) => `${m.entryId}:${m.text}`);

test('the lexicon has 75 entries with unique ids and keys', () => {
  assert.equal(LEXICON.length, 75);
  assert.equal(new Set(LEXICON.map((e) => e.id)).size, 75);
  const owner = new Map<string, string>();
  for (const e of LEXICON) {
    for (const form of [e.term, ...e.variants]) {
      const key = normalizeKey(form);
      assert.ok(!owner.has(key) || owner.get(key) === e.id, `"${form}" belongs to both ${owner.get(key)} and ${e.id}`);
      owner.set(key, e.id);
    }
  }
});

test('every definition is plain, at most 25 words and ends with a period', () => {
  for (const e of LEXICON) {
    const words = e.definition.split(/\s+/).filter(Boolean).length;
    assert.ok(words <= 25, `${e.id}: ${words} words`);
    assert.match(e.definition, /\.$/, `${e.id} ends with a period`);
    assert.ok(!e.definition.toLowerCase().includes(e.term.toLowerCase() + ' is'), `${e.id} does not open with "<term> is"`);
  }
});

test('the spec terms from the planning chat are present', () => {
  assert.deepEqual(terms('synthesize the propagated uncertainty in a scaffolded peer critique'),
    ['synthesize:synthesize', 'propagated-uncertainty:propagated uncertainty', 'scaffolded-peer-critique:scaffolded peer critique']);
});

test('matching is leftmost-longest and case-insensitive', () => {
  assert.deepEqual(terms('The Instantaneous Rate of Change and an instantaneous rate.'),
    ['instantaneous-rate:Instantaneous Rate of Change', 'instantaneous-rate:instantaneous rate']);
  assert.deepEqual(terms('a left Riemann sum'), ['riemann-sum:left Riemann sum']);
  assert.deepEqual(terms('relative uncertainty, then uncertainty'), ['relative-uncertainty:relative uncertainty', 'uncertainty:uncertainty']);
});

test('matching respects word boundaries', () => {
  assert.deepEqual(terms('derivative, not derive'), ['derivative:derivative', 'derive:derive']);
  assert.deepEqual(terms('limited time, limitless'), []);
  assert.deepEqual(terms('non-numerator and numerators'), ['numerator:numerators']);
  assert.deepEqual(terms('three pre-lab questions'), ['pre-lab:pre-lab']);
});

test('whitespace inside a term may be any run of spaces', () => {
  assert.deepEqual(terms('the  definite\tintegral'), ['definite-integral:definite\tintegral']);
});

test('wrong-sense guards: a preceding word that changes the meaning cancels the match', () => {
  assert.deepEqual(terms('the word limit and the time limit'), []);
  assert.deepEqual(terms('a two-week period, a class period'), []);
  assert.deepEqual(terms('in the public domain; a key factor'), []);
  assert.deepEqual(terms('protein synthesis and economic uncertainty'), []);
  assert.deepEqual(terms('the limit and the period'), ['limit:limit', 'period:period'], 'unguarded uses still match');
  for (const e of LEXICON) for (const w of e.notAfter ?? []) assert.equal(w, w.toLowerCase(), `${e.id}: "${w}" is lowercase`);
});

test('a case-sensitive entry only matches its exact spelling', () => {
  assert.deepEqual(terms('Use APA style.'), ['apa-style:APA style']);
  assert.deepEqual(terms('use apa style'), []);
});

test('a match never crosses a math placeholder', () => {
  assert.deepEqual(terms(`the definite${MATH_PLACEHOLDER}integral`), []);
  assert.deepEqual(terms(`${MATH_PLACEHOLDER}limit${MATH_PLACEHOLDER}`), ['limit:limit']);
});

test('an empty or custom lexicon works; bad input gives no matches', () => {
  assert.deepEqual(findTerms('anything', compileLexicon([])), []);
  const custom: LexiconEntry[] = [{ id: 'x', term: 'flux', variants: ['fluxes'], definition: 'Flow per area.', domain: 'physics' }];
  assert.deepEqual(findTerms('two fluxes', compileLexicon(custom)).map((m) => m.text), ['fluxes']);
  assert.deepEqual(findTerms(null as unknown as string, matcher), []);
  assert.deepEqual(findTerms('', matcher), []);
});

test('200 KB of jargon-dense text matches in well under 500 ms', () => {
  const para = 'Evaluate the definite integral and justify each step; the propagated uncertainty and the limit matter. ';
  const big = para.repeat(Math.ceil(200_000 / para.length));
  const t0 = performance.now();
  const found = findTerms(big, matcher);
  const ms = performance.now() - t0;
  assert.ok(found.length > 1000);
  assert.ok(ms < 500, `${ms.toFixed(1)} ms`);
});
