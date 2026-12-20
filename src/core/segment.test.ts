import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ABBREVIATIONS, splitSentences } from './segment.ts';
import { MATH_PLACEHOLDER as M } from './text.ts';

const split = (s: string): string[] => splitSentences(s).map((sp) => s.slice(sp.start, sp.end));

test('splits after . ! ? followed by space and a capital, digit, quote or the end', () => {
  assert.deepEqual(split('One. Two! Three? Four'), ['One.', 'Two!', 'Three?', 'Four']);
  assert.deepEqual(split('Read it. 3 problems follow.'), ['Read it.', '3 problems follow.']);
  assert.deepEqual(split('Done. "Next" starts here.'), ['Done.', '"Next" starts here.']);
  assert.deepEqual(split('Wait... Then go. Really?! Yes.'), ['Wait...', 'Then go.', 'Really?!', 'Yes.']);
});

test('enumerators and pasted bullets start sentences; numbered abbreviations and "et al." do not end them', () => {
  assert.deepEqual(split('(a) Find x. (b) Explain why.'), ['(a) Find x.', '(b) Explain why.']);
  assert.deepEqual(split('Done. [Note] Next.'), ['Done.', '[Note] Next.']);
  assert.deepEqual(split('Submit it. \u2022 Then rest.'), ['Submit it.', '\u2022 Then rest.']);
  assert.deepEqual(split('Use Eq. (3) here. See Fig. [2] too.'), ['Use Eq. (3) here.', 'See Fig. [2] too.']);
  assert.deepEqual(split('Smith et al. Found it. Cite it.'), ['Smith et al. Found it.', 'Cite it.']);
});

test('the deadline sentence: a time abbreviation can end a sentence', () => {
  assert.deepEqual(split('Submit it by Friday at 11:59 p.m. Late work loses 10%.'), ['Submit it by Friday at 11:59 p.m.', 'Late work loses 10%.']);
  assert.deepEqual(split('Meet at 9 a.m. on Monday. Bring a calculator.'), ['Meet at 9 a.m. on Monday.', 'Bring a calculator.']);
  assert.deepEqual(split('Due by 5 p.m. 10% off per late day.'), ['Due by 5 p.m.', '10% off per late day.']);
  assert.deepEqual(split('Bring pens, paper, etc. The lab starts at 9.'), ['Bring pens, paper, etc.', 'The lab starts at 9.']);
});

test('titles, Latin and weekday abbreviations never end a sentence', () => {
  assert.deepEqual(split('Dr. Smith teaches. Class starts soon.'), ['Dr. Smith teaches.', 'Class starts soon.']);
  assert.deepEqual(split('Use a law, e.g. Newton. Or not.'), ['Use a law, e.g. Newton.', 'Or not.']);
  assert.deepEqual(split('(e.g. Hooke) applies. Next.'), ['(e.g. Hooke) applies.', 'Next.']);
  assert.deepEqual(split('Mass is approx. 5 kg here.'), ['Mass is approx. 5 kg here.']);
  assert.deepEqual(split('Theory vs. Experiment is the theme.'), ['Theory vs. Experiment is the theme.']);
  assert.deepEqual(split('Due Fri. Dec. 20 at noon.'), ['Due Fri. Dec. 20 at noon.']);
});

test('number-prefix abbreviations hold before a digit but not before a capital', () => {
  assert.deepEqual(split('Problem No. 3 is due. See Fig. 2 and Eq. (3) on p. 45.'), ['Problem No. 3 is due.', 'See Fig. 2 and Eq. (3) on p. 45.']);
  assert.deepEqual(split('Is it zero? The answer is no. Explain why.'), ['Is it zero?', 'The answer is no.', 'Explain why.']);
  assert.deepEqual(split('Let the momentum be p. Then compute it.'), ['Let the momentum be p.', 'Then compute it.']);
  assert.deepEqual(split('Due Dec. 20 at 5 p.m. sharp.'), ['Due Dec. 20 at 5 p.m. sharp.']);
});

test('decimals, versions and lowercase continuations do not split', () => {
  assert.deepEqual(split('The value is 3.14 today. Next is 2.71.'), ['The value is 3.14 today.', 'Next is 2.71.']);
  assert.deepEqual(split('It costs .5 dollars. Ok.'), ['It costs .5 dollars.', 'Ok.']);
  assert.deepEqual(split('It ends. and continues? or not! fine'), ['It ends. and continues? or not! fine']);
  assert.deepEqual(split('Use x.y notation, i.e., dots.'), ['Use x.y notation, i.e., dots.']);
});

test('math placeholders start sentences and sit inside them', () => {
  assert.deepEqual(split(`The root is ${M}. ${M} is positive.`), [`The root is ${M}.`, `${M} is positive.`]);
  assert.deepEqual(split(`Solve ${M} for ${M}. Then check.`), [`Solve ${M} for ${M}.`, 'Then check.']);
});

test('closing quotes and brackets stay with their sentence', () => {
  assert.deepEqual(split('He said "stop." Then he left.'), ['He said "stop."', 'Then he left.']);
  assert.deepEqual(split('(Why?) Because it works.'), ['(Why?)', 'Because it works.']);
  assert.deepEqual(split('She wrote \u201Cdone.\u201D Next one.'), ['She wrote \u201Cdone.\u201D', 'Next one.']);
});

test('a newline always ends a sentence', () => {
  assert.deepEqual(split('line one\nline two'), ['line one', 'line two']);
  assert.deepEqual(split('Ends.\n\nStarts lower.\nmore'), ['Ends.', 'Starts lower.', 'more']);
});

test('spans are trimmed; empty or blank text has none', () => {
  const s = '  Hello.   World.  ';
  assert.deepEqual(splitSentences(s), [{ start: 2, end: 8 }, { start: 11, end: 17 }]);
  assert.deepEqual(splitSentences(''), []);
  assert.deepEqual(splitSentences(' \t \u00A0 '), []);
  assert.deepEqual(splitSentences(undefined as unknown as string), []);
});

test('ABBREVIATIONS lists lowercase abbreviations with their dot', () => {
  for (const a of ['e.g.', 'i.e.', 'etc.', 'dr.', 'fig.', 'eq.', 'vs.', 'approx.', 'no.', 'p.', 'pp.', 'a.m.', 'p.m.']) {
    assert.ok(ABBREVIATIONS.has(a), a);
  }
  for (const a of ABBREVIATIONS) assert.match(a, /^[a-z.]+\.$/);
});

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('never throws: 1000 seeded random strings give ordered, trimmed spans covering all non-space text', () => {
  const tokens = ['a', 'B', 'Dr', 'e.g', 'p.m', 'no', '3', '.', '.', '!', '?', '\u2026', ' ', ' ', '  ', '\n', '\t', '"', "'", ')',
    '\u201D', '(', M, '\u00A0', '\u{1F600}', 'Fig', '1.5'];
  const rand = mulberry32(7);
  for (let n = 0; n < 1000; n++) {
    let s = '';
    const len = Math.floor(rand() * 60);
    for (let k = 0; k < len; k++) s += tokens[Math.floor(rand() * tokens.length)];
    let spans: readonly { start: number; end: number }[] = [];
    assert.doesNotThrow(() => { spans = splitSentences(s); }, JSON.stringify(s));
    const covered = new Array<boolean>(s.length).fill(false);
    let prev = 0;
    for (const sp of spans) {
      assert.ok(sp.start >= prev && sp.start < sp.end && sp.end <= s.length, `order ${JSON.stringify(s)}`);
      assert.ok(!/\s/.test(s[sp.start]!) && !/\s/.test(s[sp.end - 1]!), `trimmed ${JSON.stringify(s)}`);
      assert.ok(!s.slice(sp.start, sp.end).includes('\n'), 'no newline inside a sentence');
      for (let k = sp.start; k < sp.end; k++) covered[k] = true;
      prev = sp.end;
    }
    for (let k = 0; k < s.length; k++) assert.ok(covered[k] || /\s/.test(s[k]!), `uncovered ${k} in ${JSON.stringify(s)}`);
  }
});

test('long input stays linear', () => {
  const s = 'Dr. Smith said no. 3 is e.g. fine. '.repeat(6000) + 'x'.repeat(50_000) + '. End';
  const t0 = performance.now();
  const spans = splitSentences(s);
  assert.ok(performance.now() - t0 < 1000);
  assert.ok(spans.length > 6000);
});
