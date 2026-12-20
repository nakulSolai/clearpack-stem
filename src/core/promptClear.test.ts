import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PromptCategory, Sentence } from './types.ts';
import { CUE_RULES, analyzePrompt, categorize, findCues, signalsOf } from './promptClear.ts';
import { allSentences, buildPack, sentenceDisplayText } from './pack.ts';
import { MATH_PLACEHOLDER } from './text.ts';

// Fixtures are general assignment language in the style of the in-sample prompts. The held-out prompt is never used here.
const cats = (plain: string): readonly PromptCategory[] => categorize(findCues(plain), signalsOf(plain));
const sentence = (plain: string, id = 's1'): Sentence =>
  ({ id: id as Sentence['id'], blockId: 'b1', span: { start: 0, end: plain.length }, plain, runs: [{ kind: 'text', text: plain, strong: false, em: false }] });
const whenOf = (plain: string): string | null => analyzePrompt([sentence(plain)], (s) => s.plain).steps[0]?.when ?? null;

test('imperatives: plain, after a label, after a lead-in clause, after a linking adverb', () => {
  for (const s of ['Solve the equation.', 'Pre-lab: answer the questions on paper.', 'In two sentences, explain why.',
    'Then sketch the graph.', 'Next, compute the mean.', 'Before starting, write a plan.']) {
    assert.ok(cats(s).includes('action'), s);
  }
  const verb = findCues('Before starting, write a plan.').find((c) => c.ruleId === 'act-imperative');
  assert.equal(verb?.text, 'write', 'the cue points at the verb, not the lead-in clause');
});

test('expository imperatives and learning objectives are not actions', () => {
  for (const s of ['Suppose the mass doubles.', 'Notice that the timing term is doubled.', 'Let x be the length and choose a = 3.',
    'To find the slope, imagine two nearby points.', 'You should be able to compute a rate of change.', 'Direct substitution gives 0/0.']) {
    assert.deepEqual(cats(s), [], s);
  }
});

test('directives with the reader as subject are actions', () => {
  assert.deepEqual(cats('In this lab you will measure the period of a spring.'), ['action']);
  assert.deepEqual(cats('Each student must write up a summary.'), ['action', 'constraint']);
  assert.deepEqual(cats('The instructor will answer questions.'), []);
});

test('constraints: limits, prohibitions, formats, collaboration, penalties', () => {
  const yes = ['Calculators are not permitted.', 'The essay may not exceed 800 words.', 'Round each value to three decimal places.',
    'Cite your sources in MLA format.', 'You may work with one lab partner.', 'Late work loses 5 percent per day.',
    'Use at least four data points.', 'Write a one-paragraph summary.', 'Explain the result in your own words.',
    'Every table needs a caption.', 'Give an exact answer rather than a decimal.'];
  for (const s of yes) assert.ok(cats(s).includes('constraint'), s);
  const no = ['The limit does not exist at a sharp corner.', 'Each problem is worth 10 points.', 'Rates carry units of output per input.',
    'The rubric weights the analysis most heavily.', 'Read two classmates\' drafts.'];
  for (const s of no) assert.ok(!cats(s).includes('constraint'), s);
});

test('deadline gate: an anchor plus a real time, about the reader\'s own work', () => {
  assert.deepEqual(cats('Submit the report by Friday at 5 p.m.'), ['action', 'deadline']);
  assert.equal(whenOf('Submit the report by Friday at 5 p.m.'), 'by Friday at 5 p.m.');
  assert.deepEqual(cats('The project is due Monday at noon.'), ['deadline'], 'a "due" anchor needs no action');
  assert.deepEqual(cats('Late work is not accepted after Tuesday at 9 a.m.'), ['constraint', 'deadline'], 'a penalty counts as work');
  assert.equal(whenOf('Review two drafts within 48 hours of receiving them.'), 'within 48 hours');
  assert.equal(whenOf('Answer the questions before your scheduled lab session begins.'), 'before your scheduled lab session begins');
  assert.equal(whenOf('Submit the final version one week after the draft deadline, by May 3 at 11:59 p.m.'),
    'one week after the draft deadline, by May 3 at 11:59 p.m.');
});

test('deadline gate rejects schedules, step orders, past events and vague references', () => {
  assert.deepEqual(cats('Office hours run until Thursday evening this week.'), [], 'no work of the reader');
  assert.deepEqual(cats('Before collecting data, write a plan.'), ['action'], 'a step order is not a due time');
  assert.deepEqual(cats('The class met on Monday at 10 a.m.'), [], 'no anchor');
  assert.deepEqual(cats('Revise the draft after the draft deadline.'), ['action'], '"the deadline" alone names no time');
  assert.deepEqual(cats('Upload it by email.'), ['action', 'constraint'], '"by" without a time is not a deadline');
  assert.deepEqual(cats('Measure the period at 0.20 m and 1.00 m.'), ['action'], 'metres are not a.m./p.m.');
});

test('analyzePrompt skips headings and treats a question in a list as an exercise', () => {
  const doc = buildPack('# Solve the equations\n\nSolve the first one.\n\n1. Is the rate constant?\n\nIs it obvious?\n');
  assert.deepEqual(doc.prompt.steps.map((s) => [s.sentenceId, s.categories.join('+')]), [['s2', 'action'], ['s3', 'action']]);
  const q = doc.prompt.items.find((i) => i.sentenceId === 's3');
  assert.equal(q?.cues[0]?.ruleId, 'act-list-question');
});

test('items: one per sentence and category, in order; steps: one per sentence; ids in document order', () => {
  const doc = buildPack('Combine your answers into one PDF and upload it by Friday at 5 p.m. Show all work without a calculator. Nothing else here.\n');
  assert.deepEqual(doc.prompt.items.map((i) => `${i.id}:${i.sentenceId}:${i.category}`),
    ['p1:s1:action', 'p2:s1:constraint', 'p3:s1:deadline', 'p4:s2:action', 'p5:s2:constraint']);
  assert.deepEqual(doc.prompt.steps.map((s) => `${s.id}:${s.itemIds.join(',')}`), ['t1:p1,p2,p3', 't2:p4,p5']);
  assert.equal(doc.prompt.items[2]?.when, 'by Friday at 5 p.m.');
  assert.equal(doc.prompt.items[0]?.when, null, 'when is only set on deadline items');
  const ids = new Set(allSentences(doc).map((s) => s.id));
  for (const item of doc.prompt.items) {
    assert.ok(ids.has(item.sentenceId));
    assert.ok(item.cues.length > 0);
  }
  assert.deepEqual([doc.stats.actions, doc.stats.constraints, doc.stats.deadlines], [2, 2, 1]);
});

test('item text is the display form, with math spoken', () => {
  const doc = buildPack('Solve $x^2 = 4$ by hand.\n');
  const s = allSentences(doc)[0] as Sentence;
  assert.equal(doc.prompt.items[0]?.text, sentenceDisplayText(s, doc.math));
  assert.equal(doc.prompt.items[0]?.text, 'Solve x squared equals 4 by hand.');
});

test('custom rules replace the defaults; an empty rule set finds nothing', () => {
  assert.deepEqual(analyzePrompt([sentence('Solve it by Friday at 5 p.m.')], (s) => s.plain, []), { items: [], steps: [] });
  assert.ok(CUE_RULES.every((r) => r.pattern.flags.includes('g')), 'every rule is global');
  assert.equal(new Set(CUE_RULES.map((r) => r.id)).size, CUE_RULES.length);
});

test('findCues is total and fast', () => {
  assert.deepEqual(findCues(''), []);
  assert.deepEqual(findCues(null as unknown as string), []);
  assert.doesNotThrow(() => cats(`${MATH_PLACEHOLDER}${MATH_PLACEHOLDER} by ${MATH_PLACEHOLDER} \u{1F600} due`));
  const long = 'Submit the report by Friday at 5 p.m. and do not exceed six pages, without help, ';
  const big = long.repeat(Math.ceil(200_000 / long.length));
  const t0 = performance.now();
  const n = findCues(big).length;
  const ms = performance.now() - t0;
  assert.ok(n > 1000);
  assert.ok(ms < 500, `${ms.toFixed(1)} ms`);
});

// ── v2 regression suite: messy real-world phrasing across subjects (general language; never the held-out prompt) ──

const stepsOf = (md: string): string[] =>
  buildPack(md).prompt.steps.map((s) => `${s.categories.join('+')}${s.when ? ` [${s.when}]` : ''}`);

test('pasted formats: bullets, enumerators, zero-width spaces, ligatures and curly apostrophes', () => {
  assert.deepEqual(stepsOf('\u2022 Submit the essay by Friday at 5 pm.\n\u2022 Do not exceed 3 pages.\n'),
    ['action+deadline [by Friday at 5 pm]', 'constraint']);
  assert.deepEqual(stepsOf('(a) Find the derivative. (b) Explain why it is zero.\n'), ['action', 'action']);
  assert.deepEqual(stepsOf('Sub\u200Bmit the report by Friday at 5 p.m.\n'), ['action+deadline [by Friday at 5 p.m.]']);
  assert.deepEqual(stepsOf('\uFB01nd the mean.\n'), ['action']);
  assert.deepEqual(cats('Don\u2019t use calculators.'), ['constraint']);
});

test('phrasal and passive instructions are actions; "Remember that..." is not', () => {
  assert.deepEqual(cats('Be sure to label both axes.'), ['action']);
  assert.deepEqual(cats('Make sure your code runs.'), ['action']);
  assert.deepEqual(cats('Remember to cite every source.'), ['action', 'constraint']);
  assert.deepEqual(cats('Remember that the derivative is a limit.'), []);
  assert.deepEqual(cats('All homework must be submitted by 11:59 PM ET on Sunday.'), ['action', 'constraint', 'deadline']);
});

test('optional and extra-credit work is never an action or a deadline; its rules still count', () => {
  assert.deepEqual(cats('Optional: attend the review session on Thursday at 6 p.m.'), []);
  assert.deepEqual(cats('For extra credit, solve problem 9 by Friday.'), []);
  assert.deepEqual(cats('Optional: you may not use more than two pages.'), ['constraint']);
});

test('description is not a rule: weak cues need a sentence about the reader\'s work', () => {
  for (const s of ['Early telescopes used lenses rather than mirrors.', 'There is no known closed form for this integral.',
    'Light sources emit photons in all directions.', 'A polynomial of degree n has at most n roots.',
    'Water is about 70 percent of the body by mass.', 'Historians disagree about the causes rather than the effects.',
    'Late afternoon light is warmer.', 'You will not be graded on spelling.']) {
    assert.deepEqual(cats(s), [], s);
  }
  // The same cues in a sentence about the work do count.
  assert.deepEqual(cats('Your essay should use primary sources rather than encyclopedias.'), ['constraint']);
  assert.deepEqual(cats('Late reports lose 5% per day.'), ['constraint']);
  assert.deepEqual(cats('Calculators are not permitted.'), ['constraint'], 'strong cues count anywhere');
});

// v3: v2's range cue took only a one-digit upper bound ("between 2 and 15 pages" never matched). Found by the blind
// held-out-v2 run; these fixtures are general language, not the held-out text.
test('ranges and bounds read whole numbers, and still need a sentence about the work', () => {
  const quantity = (plain: string): string[] => findCues(plain).filter((c) => c.ruleId === 'con-quantity').map((c) => c.text);
  assert.deepEqual(quantity('Keep your report between 2 and 15 pages.'), ['between 2 and 15']);
  assert.deepEqual(quantity('Sample between 100 Hz and 10 kHz.'), ['between 100 Hz and 10']);
  assert.deepEqual(quantity('Your sample should hold between 1,200 and 2,500 responses.'), ['between 1,200 and 2,500']);
  assert.deepEqual(quantity('Choose a step size between 0.5 and 2.5.'), ['between 0.5 and 2.5'], 'final period left out');
  assert.deepEqual(quantity('Keep the abstract ≤ 300 words.'), ['≤ 300'], 'the bound cue shows the whole number');
  assert.deepEqual(cats('Write a report between 2 and 15 pages.'), ['action', 'constraint']);
  assert.deepEqual(cats('Your lab report should be between 4 and 10 pages long.'), ['constraint']);
  // A range inside description is still not a rule.
  for (const s of ['Census methods changed a great deal between 1950 and 1970.', 'The river rose between 12 and 18 feet that spring.']) {
    assert.deepEqual(cats(s), [], s);
  }
});

test('deadline language: dates, times, zones, events and anchors', () => {
  const cases: [string, string][] = [
    ['Upload your draft by Dec 20 at noon.', 'by Dec 20 at noon'],
    ['Submit by 23:59 EST on 12/20.', 'by 23:59 EST on 12/20'],
    ['Turn in your lab report on Friday.', 'on Friday'],
    ['Read Chapter 4 before class.', 'before class'],
    ['Push your code to the repository by 11:59 PM PT on Friday.', 'by 11:59 PM PT on Friday'],
    ['Email the form no later than 20 December 2026.', 'no later than 20 December 2026'],
    ['Post your reply by the end of the day.', 'by the end of the day'],
    ['Finish the quiz within two days.', 'within two days'],
    ['Bring the signed sheet at the start of lecture.', 'at the start of lecture'],
  ];
  for (const [s, when] of cases) assert.equal(whenOf(s), when, s);
  assert.deepEqual(stepsOf('## Due Friday, December 20 at 11:59 p.m.\n\nWrite the essay.\n'),
    ['deadline [Due Friday, December 20 at 11:59 p.m.]', 'action'], 'a heading can state a deadline');
});

test('not deadlines: the past, schedules and headings without "due"', () => {
  assert.deepEqual(cats('Last Friday at 2 p.m. we started the unit.'), []);
  assert.deepEqual(cats('Your instructor holds office hours on Wednesday at 2 p.m.'), []);
  assert.deepEqual(stepsOf('## Week 3 on Friday\n\nNothing to do yet.\n'), [], 'a heading without due/deadline is a title');
  assert.deepEqual(stepsOf('# Problem 5: Simplify, then evaluate\n'), [], 'headings never carry actions');
});

test('cross-subject prompts', () => {
  assert.deepEqual(cats('Do not use external libraries other than NumPy.'), ['constraint']);
  assert.deepEqual(cats('Your essay must be 1,000 to 1,200 words and use MLA format.'), ['constraint']);
  assert.deepEqual(cats('Generative AI tools are not allowed on this assignment.'), ['constraint']);
  assert.deepEqual(cats('Label each organelle and include a scale bar.'), ['action']);
  assert.deepEqual(cats('Balance the equation and show the mole ratio.'), ['action']);
  assert.deepEqual(cats('Run the test suite and commit your changes before Friday at noon.'), ['action', 'deadline']);
});
