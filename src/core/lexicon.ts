/**
 * Jargon lexicon for the glossary: 75 terms, each with an original plain-language definition (<= 25 words).
 * Matching is whole-word, case-insensitive unless an entry is caseSensitive, leftmost-longest, and never
 * crosses a math placeholder (U+FFFC). Pure; compiled once per lexicon.
 * Wrong-sense guards: `notAfter` drops a match after a word that changes its meaning ("word limit", "time period",
 * "protein synthesis"); `needsContext` marks everyday words whose technical sense only applies in a document that
 * shows that domain (buildPack checks the document before defining them).
 */
import type { LexiconEntry, LexiconMatcher, TermMatch } from './types.ts';
import { MATH_PLACEHOLDER, normalizeKey } from './text.ts';

type Guards = Pick<LexiconEntry, 'notAfter' | 'needsContext'>;
const e = (id: string, term: string, domain: LexiconEntry['domain'], definition: string, variants: readonly string[] = [], guards: Guards = {}): LexiconEntry =>
  ({ id, term, variants, definition, domain, ...guards });
/** Everyday words that also have a technical sense: defined only where the document shows the domain. */
const CONTEXT: Guards = { needsContext: true };

export const LEXICON: readonly LexiconEntry[] = [
  // ── academic: words that say what kind of thinking a task wants ──
  e('synthesize', 'synthesize', 'academic', 'Combine results or ideas from several places into one connected argument, instead of listing them one after another.',
    ['synthesise', 'synthesizes', 'synthesizing', 'synthesized', 'synthesis'],
    { notAfter: ['protein', 'chemical', 'organic', 'dna', 'rna', 'peptide', 'total', 'asymmetric', 'speech'] }),
  e('methodology', 'methodology', 'academic', 'Your overall plan for collecting and analyzing data, plus the reasons that plan suits the question.', ['methodologies']),
  e('empirical', 'empirical', 'academic', 'Based on measurements or observations you actually make, not on theory alone.', ['empirically']),
  e('quantify', 'quantify', 'academic', 'Express something as a number, ideally with units and an uncertainty.',
    ['quantifies', 'quantifying', 'quantified', 'quantification']),
  e('rigorous', 'rigorous', 'academic', 'Careful and complete: every step has a stated reason, and nothing is left for the reader to fill in.',
    ['rigorously', 'rigor', 'rigour']),
  e('justify', 'justify', 'academic', 'Give the reason a step is valid, such as the rule, theorem or measurement it depends on.',
    ['justifies', 'justifying', 'justified', 'justification', 'justifications']),
  e('derive', 'derive', 'academic', 'Work out a result step by step from facts you already have, showing every step.',
    ['derives', 'deriving', 'derived', 'derivation', 'derivations']),
  e('interpret', 'interpret', 'academic', 'Explain what a result means in the real situation, including its units.',
    ['interprets', 'interpreting', 'interpreted', 'interpretation']),
  e('evaluate', 'evaluate', 'academic', 'In math, work out the value of an expression. In writing, judge strengths and weaknesses using evidence.',
    ['evaluates', 'evaluating', 'evaluated', 'evaluation']),
  e('approximate', 'approximate', 'academic', 'Close to the true value but not exact; also, to find such a value on purpose.',
    ['approximates', 'approximating', 'approximated', 'approximation', 'approximations', 'approximately']),
  e('rubric', 'rubric', 'academic', 'The scoring guide that lists what graders look for and how many points each part is worth.', ['rubrics']),
  e('deliverable', 'deliverable', 'academic', 'Something you must hand in, such as a draft, a report or a set of answers.', ['deliverables']),
  e('logistics', 'logistics', 'academic', 'The practical details of an assignment: the format, where and when to submit, and the rules.', ['logistical']),
  e('coherent', 'coherent', 'academic', 'Logically connected, so each part follows from the one before and the whole reads as one argument.',
    ['coherence', 'coherently']),
  e('hypothesis', 'hypothesis', 'academic', 'A testable prediction, written before you collect data, about what you expect to happen and why.',
    ['hypotheses', 'hypothesize', 'hypothesise']),
  e('collaborator', 'collaborator', 'academic', 'A person you worked with on the assignment. Many courses ask you to name every collaborator.',
    ['collaborators', 'collaboration', 'collaborate', 'collaborating']),
  e('partial-credit', 'partial credit', 'academic', 'Some of the points for a problem, given for correct steps even when the final answer is wrong.'),
  e('late-penalty', 'late penalty', 'academic', 'Points taken off for handing work in after the deadline, often a percentage for each day late.',
    ['late penalties']),
  e('office-hours', 'office hours', 'academic', 'Set times when the instructor is available to answer questions, usually without an appointment.', ['office hour']),
  e('course-portal', 'course portal', 'academic', 'The course website where you find materials and upload assignments.', ['learning management system']),
  e('worked-example', 'worked example', 'academic', 'A problem solved step by step to show a method you can follow on similar problems.',
    ['worked examples', 'worked solution', 'worked solutions']),

  // ── writing ──
  e('peer-critique', 'peer critique', 'writing', 'Feedback you give on a classmate\'s draft and receive on your own, usually guided by the rubric.',
    ['peer critiques', 'peer feedback']),
  e('scaffolded-peer-critique', 'scaffolded peer critique', 'writing', 'Peer feedback done in guided stages, where prompts or a rubric tell you what to look for at each stage.',
    ['scaffolded peer review']),
  e('annotated-bibliography', 'annotated bibliography', 'writing', 'A list of sources in which each entry has a short note on what the source says and why it helped.',
    ['annotated bibliographies']),
  { id: 'apa-style', term: 'APA style', variants: ['APA format'], domain: 'writing', caseSensitive: true,
    definition: 'A citation format from the American Psychological Association: author and year in the sentence, full details in a reference list.' },
  e('cite', 'cite', 'writing', 'Name the source of an idea, number, figure or quotation so a reader can find it.',
    ['cites', 'citing', 'cited', 'citation', 'citations']),
  e('figure-caption', 'figure caption', 'writing', 'The text under a graph or diagram that says what it shows and how the data were collected.',
    ['figure captions', 'caption', 'captions']),
  e('thesis', 'thesis', 'writing', 'The main claim your paper argues for, usually stated in one sentence near the start.', ['thesis statement', 'theses']),
  e('paraphrase', 'paraphrase', 'writing', 'Restate an idea in your own words and sentence structure. You still have to cite where it came from.',
    ['paraphrases', 'paraphrasing', 'paraphrased']),
  e('plagiarism', 'plagiarism', 'writing', 'Presenting someone else\'s words or ideas as your own, even by accident.',
    ['plagiarize', 'plagiarise', 'plagiarized', 'plagiarizing']),
  e('academic-integrity', 'academic integrity', 'writing', 'The rules for honest work: do your own work, cite your sources, and stay within the collaboration limits.',
    ['academic honesty', 'honor code']),
  e('in-text-citation', 'in-text citation', 'writing', 'A short source note inside a sentence, such as (Lee, 2024), that points to the full reference.',
    ['in-text citations', 'parenthetical citation']),

  // ── math ──
  e('quadratic-formula', 'quadratic formula', 'math', 'The formula that gives the solutions of any equation of the form ax² + bx + c = 0.'),
  e('critical-point', 'critical point', 'math', 'An input where a function\'s derivative is zero or undefined; highest and lowest points happen there.',
    ['critical points', 'critical number', 'critical numbers']),
  e('definite-integral', 'definite integral', 'math', 'The total amount a quantity accumulates between two input values, pictured as the signed area under a curve.',
    ['definite integrals']),
  e('ftc', 'Fundamental Theorem of Calculus', 'math', 'The result that links derivatives and integrals: a definite integral equals the change in an antiderivative between the limits.'),
  e('antiderivative', 'antiderivative', 'math', 'A function whose derivative is the function you started with. It is the key to evaluating definite integrals.',
    ['antiderivatives', 'indefinite integral']),
  e('riemann-sum', 'Riemann sum', 'math', 'An estimate of an integral made by adding up the areas of thin rectangles under the curve.',
    ['Riemann sums', 'left Riemann sum', 'right Riemann sum']),
  e('subinterval', 'subinterval', 'math', 'One of the smaller pieces an interval is cut into, for example the rectangle widths in a Riemann sum.', ['subintervals']),
  e('indeterminate-form', 'indeterminate form', 'math', 'An expression such as 0/0 that has no set value, so the limit needs more work, such as factoring.',
    ['indeterminate forms']),
  e('limit', 'limit', 'math', 'The value a function\'s output gets closer and closer to as the input approaches a particular number.', ['limits'],
    { ...CONTEXT, notAfter: ['word', 'page', 'time', 'character', 'credit', 'size', 'file', 'speed', 'age', 'length', 'upload', 'attempt', 'submission', 'slide', 'late'] }),
  e('derivative', 'derivative', 'math', 'How fast a function is changing at a point: the slope of its tangent line there.', ['derivatives'], CONTEXT),
  e('differentiable', 'differentiable', 'math', 'Having a derivative at that point. The graph is smooth there, with no corner, jump or break.', ['differentiability']),
  e('instantaneous-rate', 'instantaneous rate of change', 'math', 'How fast a quantity is changing at one exact moment. It equals the derivative.',
    ['instantaneous rate', 'instantaneous rates of change']),
  e('average-rate', 'average rate of change', 'math', 'The change in output divided by the change in input over an interval: the slope of a secant line.',
    ['average rate', 'average rates of change']),
  e('secant-line', 'secant line', 'math', 'A straight line drawn through two points on a curve.', ['secant lines']),
  e('tangent-line', 'tangent line', 'math', 'A straight line that touches a curve at one point and has the same slope as the curve there.', ['tangent lines']),
  e('interval', 'interval', 'math', 'All the numbers between two endpoints, such as every x from 1 to 4.', ['intervals'], CONTEXT),
  e('geometric-series', 'geometric series', 'math', 'A sum in which each term is the previous term times the same fixed number, called the ratio.'),
  e('partial-sum', 'partial sum', 'math', 'The total of only the first few terms of a series.', ['partial sums']),
  e('nested-fraction', 'nested fraction', 'math', 'A fraction with another fraction inside its numerator or denominator.',
    ['nested fractions', 'complex fraction', 'complex fractions']),
  e('numerator', 'numerator', 'math', 'The top part of a fraction.', ['numerators'], CONTEXT),
  e('denominator', 'denominator', 'math', 'The bottom part of a fraction. It can never be zero.', ['denominators'], CONTEXT),
  e('domain', 'domain', 'math', 'All the input values a function accepts. Values that would mean dividing by zero are left out.', ['domains'],
    { ...CONTEXT, notAfter: ['public', 'web', 'internet', 'knowledge', 'cognitive', 'affective', 'subject', 'application', 'email'] }),
  e('factor', 'factor', 'math', 'To rewrite an expression as a product of simpler pieces; each piece is called a factor.',
    ['factors', 'factoring', 'factored', 'factorize', 'factorise', 'factorization'],
    { ...CONTEXT, notAfter: ['key', 'major', 'main', 'risk', 'deciding', 'contributing', 'important', 'human', 'critical', 'limiting', 'impact', 'social', 'environmental', 'economic', 'safety'] }),
  e('substitution', 'substitution', 'math', 'Replacing a variable with a number or another expression.',
    ['substitute', 'substitutes', 'substituting', 'substituted'], CONTEXT),
  e('exact-value', 'exact value', 'math', 'A value written precisely, such as √3 or 5/2, instead of a rounded decimal.',
    ['exact values', 'exact answer', 'exact answers', 'exact form']),
  e('real-solution', 'real solution', 'math', 'A solution that is an ordinary number on the number line, not an imaginary number.',
    ['real solutions', 'real root', 'real roots'], CONTEXT),

  // ── physics ──
  e('period', 'period', 'physics', 'The time one complete back-and-forth swing or cycle takes.', ['periods'],
    { ...CONTEXT, notAfter: ['time', 'class', 'grace', 'trial', 'waiting', 'review', 'comment', 'study', 'lab', 'probation', 'late', 'submission', 'reading', 'transition', 'historical', 'week', 'day', 'month', 'year', 'semester', 'term', 'quarter', 'exam', 'testing', 'free'] }),
  e('propagated-uncertainty', 'propagated uncertainty', 'physics', 'The uncertainty in a calculated result, worked out from the uncertainties of the measurements that went into it.',
    ['propagation of uncertainty', 'uncertainty propagation', 'error propagation', 'propagated error']),
  e('uncertainty', 'uncertainty', 'physics', 'How far a measured value might be from the true value, usually written as plus or minus an amount.', ['uncertainties'],
    { ...CONTEXT, notAfter: ['economic', 'political', 'social', 'policy', 'emotional', 'financial'] }),
  e('relative-uncertainty', 'relative uncertainty', 'physics', 'The uncertainty divided by the measured value, often written as a percentage.',
    ['relative uncertainties', 'fractional uncertainty', 'percent uncertainty']),
  e('small-angle', 'small-angle approximation', 'physics', 'Treating the sine of a small angle as the angle itself (in radians), which makes the pendulum formula simple.',
    ['small-angle model', 'small angle approximation']),
  e('gravitational-field-strength', 'gravitational field strength', 'physics', 'How strongly gravity pulls on each kilogram, about 9.8 newtons per kilogram near Earth\'s surface. Written g.',
    ['gravitational acceleration', 'acceleration due to gravity']),
  e('simple-pendulum', 'simple pendulum', 'physics', 'A small mass on a light string or rod, swinging under gravity, with friction ignored.', ['simple pendulums']),
  e('error-analysis', 'error analysis', 'physics', 'Working out how big your uncertainties are, where they come from and how they affect your result.'),

  // ── lab ──
  e('significant-figures', 'significant figures', 'lab', 'The digits in a measurement that are actually known, plus one estimated digit.',
    ['significant figure', 'significant digits', 'sig figs']),
  e('intermediate-results', 'intermediate results', 'lab', 'Values partway through a calculation. Keep extra digits in them and round only the final answer.',
    ['intermediate result']),
  e('pre-lab', 'pre-lab', 'lab', 'Questions or tasks to finish before the lab session, so you arrive ready to measure.', ['prelab', 'pre-labs']),
  e('error-bars', 'error bars', 'lab', 'Lines through a point on a graph that show the range the true value probably lies in.', ['error bar']),
  e('systematic-error', 'systematic error', 'lab', 'An error that shifts every measurement the same way, such as a misread ruler. Averaging does not remove it.',
    ['systematic errors']),
  e('random-error', 'random error', 'lab', 'Unpredictable scatter between repeated measurements. Averaging many trials reduces its effect.', ['random errors']),
  e('independent-variable', 'independent variable', 'lab', 'The quantity you deliberately change in an experiment, such as a pendulum\'s length.', ['independent variables']),
  e('dependent-variable', 'dependent variable', 'lab', 'The quantity you measure to see how it responds, such as a pendulum\'s period.', ['dependent variables']),
  e('line-of-best-fit', 'line of best fit', 'lab', 'The straight line that passes as close as possible to all the data points on a graph.',
    ['best-fit line', 'line of best-fit', 'trend line']),
];

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A key as a regex body: spaces match any run of whitespace, hyphens match a hyphen. */
const keyPattern = (key: string): string => key.split(' ').map(escapeRegex).join('\\s+');

/** Builds one leftmost-longest matcher. Later entries never steal a key an earlier entry already owns. */
export function compileLexicon(entries: readonly LexiconEntry[]): LexiconMatcher {
  const byKey = new Map<string, LexiconEntry>();
  const caseSensitiveKeys = new Set<string>();
  const notAfter = new Map<string, ReadonlySet<string>>();
  for (const entry of entries) {
    if (entry.notAfter && entry.notAfter.length > 0) notAfter.set(entry.id, new Set(entry.notAfter.map((w) => w.toLowerCase())));
    for (const form of [entry.term, ...entry.variants]) {
      const key = normalizeKey(form);
      if (key === '' || byKey.has(key)) continue;
      byKey.set(key, entry);
      if (entry.caseSensitive) caseSensitiveKeys.add(form.replace(/\s+/g, ' ').trim());
    }
  }
  // Longest first, so the alternation picks the longest term at each start position.
  const keys = [...byKey.keys()].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  const body = keys.length === 0 ? '(?!)' : keys.map(keyPattern).join('|');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${body})(?![\\p{L}\\p{N}_])`, 'giu');
  return { pattern, byKey, caseSensitiveKeys, notAfter };
}

/** The lowercase word just before `index` (letters only), skipping spaces and one hyphen: "two-week period" -> "week". */
function previousWord(text: string, index: number): string {
  let k = index;
  while (k > 0 && /\s/.test(text.charAt(k - 1))) k--;
  let end = k;
  let start = k;
  while (start > 0 && /\p{L}/u.test(text.charAt(start - 1))) start--;
  if (start === end && k > 0 && text.charAt(k - 1) === '-') { end = k - 1; start = end; while (start > 0 && /\p{L}/u.test(text.charAt(start - 1))) start--; }
  return text.slice(start, end).toLowerCase();
}

/** Term matches in `text`, in order, non-overlapping. A match never contains the math placeholder. */
export function findTerms(text: string, matcher: LexiconMatcher): readonly TermMatch[] {
  if (typeof text !== 'string' || text === '') return [];
  // Reuse the compiled pattern (one big alternation); lastIndex is reset around use.
  const re = matcher.pattern.global ? matcher.pattern : new RegExp(matcher.pattern.source, matcher.pattern.flags + 'g');
  const out: TermMatch[] = [];
  re.lastIndex = 0;
  try {
    for (let m = re.exec(text); m !== null; m = re.exec(text)) {
      if (m[0] === '') { re.lastIndex++; continue; }
      const raw = m[0];
      if (raw.includes(MATH_PLACEHOLDER)) continue;
      const entry = matcher.byKey.get(normalizeKey(raw));
      if (!entry) continue;
      if (entry.caseSensitive && !matcher.caseSensitiveKeys.has(raw.replace(/\s+/g, ' '))) continue;
      const blocked = matcher.notAfter.get(entry.id);
      if (blocked && blocked.has(previousWord(text, m.index))) continue;
      out.push({ entryId: entry.id, start: m.index, end: m.index + raw.length, text: raw });
    }
  } finally {
    re.lastIndex = 0;
  }
  return out;
}
