/**
 * PromptClear: deterministic cue rules that sort a prompt's sentences into actions, constraints and deadlines.
 * Every item keeps its evidence (the cues) and its source sentence. No date math, no inference beyond the rules.
 *
 * v2 (robustness pass): strong vs weak constraint cues with a "reader's work" gate, optional/extra-credit
 * sentences, broader date/time/anchor language, a past-time guard, heading deadlines, pasted bullets and
 * enumerators. The v1 rules were frozen and scored blind on the held-out prompt first (docs/PROMPT_EVAL.md).
 */
import type {
  Cue, CueKind, CueRule, PromptAnalysis, PromptCategory, PromptItem, PromptItemId, PromptStep, PromptStepId, Sentence,
} from './types.ts';

/** Task verbs (base form) that start an instruction. Expository verbs (suppose, notice, let, imagine, consider, recall) are left out on purpose. */
const VERBS = [
  'analyse', 'analyze', 'answer', 'apply', 'approximate', 'argue', 'assess', 'attach', 'attend', 'balance', 'begin', 'bring', 'calculate',
  'cancel', 'check', 'choose', 'commit', 'cite', 'classify', 'collect', 'combine', 'compare', 'compile', 'complete', 'compose',
  'compute', 'conduct', 'construct', 'contrast', 'convert', 'create', 'critique', 'debug', 'decide', 'define', 'demonstrate',
  'derive', 'describe', 'design', 'determine', 'develop', 'discuss', 'document', 'draft', 'draw', 'edit', 'email',
  'ensure', 'estimate', 'evaluate', 'examine', 'expand', 'explain', 'explore', 'express', 'factor', 'fill', 'find', 'finish', 'fix',
  'formulate', 'give', 'graph', 'hand', 'identify', 'illustrate', 'implement', 'include', 'indicate', 'interpret', 'investigate',
  'justify', 'label', 'list', 'locate', 'make', 'mark', 'match', 'measure', 'memorize', 'name', 'organise', 'organize', 'outline',
  'perform', 'plan', 'plot', 'post', 'practice', 'practise', 'predict', 'prepare', 'present', 'print', 'produce',
  'propose', 'prove', 'provide', 'push', 'rank', 'rate', 'read', 'record', 'reflect', 'repeat', 'report', 'research',
  'respond', 'return', 'review', 'revise', 'rewrite', 'round', 'run', 'save', 'score', 'select', 'send', 'show', 'simplify', 'sketch',
  'solve', 'specify', 'start', 'state', 'study', 'submit', 'summarise', 'summarize', 'support', 'tabulate', 'take', 'test', 'trace',
  'translate', 'turn', 'type', 'upload', 'use', 'verify', 'watch', 'weigh', 'write',
].join('|');
const APOS = "['\u2019]";
const WORD_END = String.raw`(?![\p{L}\p{N}'\u2019-])`;
const NUM_WORD = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|hundred';
/** A whole written number, ending on a digit: "7", "15", "1,200", "2.5" (a sentence's final period is left out). */
const NUM = String.raw`\d(?:[\d,.]*\d)?`;
/** A pasted bullet glyph or an enumerator such as "(a)", "b)", "3.", "iv." at the start of a sentence. */
const ENUM = String.raw`(?:[\u2022\u25E6\u25AA\u25AB\u2023\u25CF\u25CB\u25A0\u25A1\u25BA\u27A2\u2043\u2013]\s*|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)]\s+)?`;
const LABEL = String.raw`(?:[^,;:?!]{1,40}:\s+)?`;
const LEAD = String.raw`(?:[^,;:?!]{1,80},\s+)?`;
const ADVERB = String.raw`(?:(?:then|next|now|also|finally|first|second|third|lastly|please|and)\s+)?`;
const START = `^${ENUM}${LABEL}${LEAD}${ADVERB}`;
const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec';
/** A weekday, date or time right after "last", "past" or "previous" refers to the past, so it is not a due time. */
const NOT_PAST = String.raw`(?<!\b(?:[Ll]ast|[Pp]ast|[Pp]revious)\s+(?:\p{L}+\s+){0,2})`;
const TZ = String.raw`(?:\s?\(?(?:ET|EST|EDT|CT|CST|CDT|MT|MST|MDT|PT|PST|PDT|UTC|GMT|AoE)\b\)?)?`;

const rule = (id: string, category: PromptCategory, kind: CueKind, source: string, flags = 'giu'): CueRule =>
  ({ id, category, kind, pattern: new RegExp(source, flags) });

/**
 * The cue rules. A rule with a capture group reports only group 1, which must end the match
 * (used to point an imperative cue at its verb rather than at the lead-in clause).
 */
export const CUE_RULES: readonly CueRule[] = [
  // ── action ──
  // Sentence-initial verb, after an optional bullet/enumerator, "Label:", lead-in clause and linking adverb.
  rule('act-imperative', 'action', 'imperative', String.raw`${START}(${VERBS})${WORD_END}`),
  // "Be sure to...", "Make sure...", "Remember to...", "Don't forget to..." ("Remember that..." stays expository).
  rule('act-phrasal', 'action', 'imperative',
    String.raw`${START}(be sure (?:to|that)|make sure|remember to|don${APOS}t forget|do not forget|take care to)\b`),
  // The reader as the subject of a directive: "you will design", "each person must write up".
  rule('act-directive', 'action', 'obligation-verb',
    String.raw`\b(?:you|each (?:student|person|group|team|of you)|every (?:student|person)|all students|students|your (?:group|team|partner))\s+(?:will|must|should|need to|needs to|have to|has to|(?:are|is) (?:required|expected|asked) to)\s+(?:also\s+)?(?:${VERBS}|carry|work|keep|meet)${WORD_END}`),
  // A passive hand-in step: "All raw data must be submitted to the portal".
  rule('act-passive', 'action', 'obligation-verb',
    String.raw`\b(?:must|should|shall|will|needs? to|ha(?:s|ve) to|(?:is|are) to)\s+be\s+(?:submitted|uploaded|turned\s+in|handed\s+in|e-?mailed|posted|sent|delivered|completed|returned|filed|printed|presented)\b`),

  // ── constraint: strong cues always count; the rest need a sentence about the reader's work (see WORK_CONTEXT) ──
  rule('con-obligation', 'constraint', 'obligation',
    String.raw`\b(?:must|(?:is|are) required|required to|needs? (?:a|an|to)|ha(?:ve|s) to|(?:is|are) expected to)\b`),
  rule('con-prohibition', 'constraint', 'prohibition',
    String.raw`\b(?:not (?:be )?(?:permitted|allowed)|may not|must not|do not|don${APOS}t|prohibited|forbidden)\b`),
  rule('con-exclusion', 'constraint', 'prohibition',
    String.raw`\b(?:never|without|rather than|instead of|only(?! if)|no\s+(?!longer\b|matter\b|doubt\b|one\b)[\p{L}][\p{L}-]*)\b`),
  rule('con-quantity', 'constraint', 'quantity',
    String.raw`\b(?:at least|at most|no more than|no fewer than|no less than|no longer than|not longer than|no shorter than|fewer than|up to|(?:a )?minimum of|(?:a )?maximum of|not (?:to )?exceed|exceeds?|or fewer|limited to|(?:word|page|length|character|time) (?:limit|count|minimum|maximum)|between ${NUM} (?:\p{L}+ )?and ${NUM})\b|[\u2264\u2265]\s?${NUM}`),
  rule('con-count', 'constraint', 'quantity',
    String.raw`\b(?:\d[\d,]*|${NUM_WORD})(?:-| | or (?:\d[\d,]*|${NUM_WORD}) )(?:words?|pages?|sentences?|paragraphs?|slides?|minutes?|characters?|sources?|references?|citations?|figures?|decimal places|places)\b`),
  rule('con-format', 'constraint', 'format',
    String.raw`\b(?:single PDF|PDF|docx?|file format|file ?names?|APA|MLA|IEEE|double-spaced|single-spaced|font|\d+-point|margins?|typed|handwritten|by hand|in (?:pen|pencil|ink)|with (?:the )?(?:correct |appropriate |proper )?units|significant figures|decimal places|exact answers?|course portal|portal|by email|via email)\b`),
  rule('con-citation', 'constraint', 'citation',
    String.raw`\b(?:cite|cited|citing|citations?|bibliograph\p{L}*|references? list|works cited|sources?)\b`),
  rule('con-presentation', 'constraint', 'presentation',
    String.raw`\b(?:captions?|error bars?|axis labels?|label(?:l)?ed axes|legend|title page|table of contents)\b`),
  // Grading consequences. "not graded on/for X" names a criterion, not a refusal, so it is left out.
  rule('con-penalty', 'constraint', 'penalty',
    String.raw`\b(?:late|penalt(?:y|ies)|deduct(?:ed|ion|ions)?|los(?:e|es|t)|percent|(?:not|never) (?:be )?(?:graded|accepted)(?!\s+(?:on|for)\b)|cannot be (?:graded|accepted)|(?:is|are) not (?:graded|accepted)(?!\s+(?:on|for)\b)|no\s+(?:\p{L}+\s+){1,3}(?:is|are|will be)\s+(?:graded|accepted)|nothing (?:is|will be) (?:graded|accepted)|no (?:credit|points)|zero (?:credit|points)|earns? (?:at most|no|zero)|partial credit|points? (?:off|deducted))\b|\d+(?:\.\d+)?\s?%`),
  rule('con-collaboration', 'constraint', 'collaboration',
    String.raw`\b(?:collaborat\p{L}*|discuss\p{L}* (?:\p{L}+ ){0,3}with|work (?:together|alone|independently|individually|in (?:pairs|groups|teams))|on your own|(?:your|their|his|her) own (?:words|work|solutions?|answers?|code|analysis)|individually|independently|(?:lab )?partners?|academic integrity|honor code|plagiar\p{L}*|cop(?:y|ied|ying) (?:from|another)|share (?:your )?(?:answers|solutions|code)|generative AI|AI (?:tools?|assistan(?:ce|ts?)|use)|ChatGPT|chatbots?|large language models?)\b`),

  // ── deadline (timing cues; deadlinePhrases() keeps them only behind an anchor) ──
  rule('due-anchor', 'deadline', 'anchor',
    String.raw`\b(?:by|before|due|deadline|no\s+later\s+than|not\s+later\s+than|until|till|after|within|prior\s+to|on\s+or\s+before|ahead\s+of|in\s+advance\s+of|once|closes?|on|at)\b`),
  rule('due-weekday', 'deadline', 'weekday',
    String.raw`${NOT_PAST}\b(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)days?|[Tt]oday|[Tt]onight|[Tt]omorrow)\b|${NOT_PAST}\b(?:Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri)\b\.?|\b(?:Sat|Sun)\.`, 'gu'),
  rule('due-date', 'deadline', 'date',
    String.raw`${NOT_PAST}\b(?:${MONTHS})\.?\s+\d{1,2}(?:st|nd|rd|th)?\b(?:,?\s+\d{4}\b)?|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:${MONTHS})\b\.?(?:,?\s+\d{4}\b)?|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b|\b[Ww]eek\s+\d{1,2}\b|\bthe\s+\d{1,2}(?:st|nd|rd|th)\b`, 'gu'),
  rule('due-time', 'deadline', 'time',
    String.raw`${NOT_PAST}(?:\b\d{1,2}(?::\d{2})?\s?(?:a\.m\.|p\.m\.|A\.M\.|P\.M\.|[AaPp][Mm](?![\p{L}]))|\b\d{1,2}:\d{2}\b|\b(?:noon|midnight|morning|afternoon|evening)\b)${TZ}`, 'gu'),
  rule('due-relative', 'deadline', 'relative',
    String.raw`\b(?:\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen|twenty-four|forty-eight|seventy-two)\s+(?:(?:business|school|calendar)\s+)?(?:hours?|days?|weeks?)(?:\s+(?:after|before|from))?\b|\b(?:the\s+)?(?:start|beginning|end)\s+of\s+(?:the\s+|your\s+)?(?:day|week|class|lecture|lab|section|recitation|exam|term|semester|quarter|session)\b|\bnext\s+(?:week|class|lecture|lab|session|meeting)\b|\b(?:end of day|close of business|EOD|COB)\b`),
  rule('due-event', 'deadline', 'event',
    String.raw`\b(?:the|your|each|our|this|next)\s+(?:(?:scheduled|next|first|last|final|upcoming|weekly)\s+)?(?:lab\s+session|lab\s+period|lab|class(?:\s+(?:session|period|meeting))?|lecture|recitation|discussion\s+section|section\s+meeting|section|tutorial|exam|midterm|final\s+exam|quiz)(?:\s+(?:begins|starts|ends|meets))?\b|(?<=\b(?:before|after|by|until|at)\s)(?:class|lecture|lab|recitation|section|seminar|tutorial)\b`),
  rule('due-event-ref', 'deadline', 'event',
    String.raw`\b(?:the|your|each|this)\s+(?:(?:draft|final|report|project|submission|original)\s+)?(?:deadline|due\s+date|cut-?off)\b`),
];

/** Constraint cues that count anywhere; every other constraint cue needs a sentence about the reader's work. */
const STRONG_CONSTRAINT = new Set(['con-obligation', 'con-prohibition']);

/**
 * A sentence about the reader's work: it addresses the reader, states a rule, or names something handed in.
 * Without one of these, weak cues ("rather than", "no", "sources", "%", "five pages") are description, not rules.
 */
const WORK_CONTEXT = new RegExp(String.raw`\b(?:you|your|yours|yourself|yourselves)\b|\byou${APOS}(?:re|ll|ve)\b|\b(?:each|every|all) (?:student|person|group|team|member|partner)s?\b|\bstudents?\b|\b(?:must|may|should|shall|cannot|can${APOS}t|(?:is|are) (?:to|not)|will (?:not )?be|needs? to|required|allowed|permitted|expected|accepted|graded)\b|\b(?:submissions?|assignments?|homework|reports?|essays?|papers?|drafts?|projects?|answers?|solutions?|responses?|deliverables?|work|files?|bibliograph(?:y|ies)|presentations?|worksheets?|problem sets?|write-?ups?|discussions?|analys[ie]s|conclusions?|quiz(?:zes)?|exams?|graphs?|figures?|tables?|captions?|citations?|references)\b`, 'iu');
/** Optional or extra-credit work: never an action or a deadline (labeling guide). */
const OPTIONAL = /\b(?:optional(?:ly)?|not required|extra credit|bonus (?:question|problem|point|task)s?|if you (?:wish|like|want)|(?:you are|you['\u2019]re) welcome to|encouraged but not required)\b/iu;

/** Sentence-level signals that change how cues are read. */
export interface SentenceSignals {
  /** The sentence is about the reader's work, so weak constraint cues count (default true when omitted). */
  readonly workContext?: boolean;
  /** Optional or extra-credit: no action, no deadline. */
  readonly optional?: boolean;
  /** A heading: only a "due"/"deadline" phrase counts. */
  readonly heading?: boolean;
}

/** The signals PromptClear reads from a sentence's own text. */
export function signalsOf(plain: string): SentenceSignals {
  const text = typeof plain === 'string' ? plain : '';
  return { workContext: WORK_CONTEXT.test(text), optional: OPTIONAL.test(text), heading: false };
}

const CATEGORY_ORDER: readonly PromptCategory[] = ['action', 'constraint', 'deadline'];

/** All cues in `plain`, sorted by start then end. Total: bad input gives []. */
export function findCues(plain: string, rules: readonly CueRule[] = CUE_RULES): readonly Cue[] {
  if (typeof plain !== 'string' || plain === '') return [];
  const out: Cue[] = [];
  for (const r of rules) {
    // Reuse the rule's own global regex (compiling every pattern per sentence dominated the cost); lastIndex is reset around use.
    const re = r.pattern.global ? r.pattern : new RegExp(r.pattern.source, r.pattern.flags + 'g');
    re.lastIndex = 0;
    try {
      for (let m = re.exec(plain); m !== null; m = re.exec(plain)) {
        if (m[0] === '') { re.lastIndex++; continue; }
        const group = m[1];
        const end = m.index + m[0].length;
        const start = typeof group === 'string' && group !== '' ? end - group.length : m.index;
        out.push({ ruleId: r.id, category: r.category, kind: r.kind, start, end, text: plain.slice(start, end) });
      }
    } finally {
      re.lastIndex = 0;
    }
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end || (a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0));
}

/** Largest gap (characters) between neighbouring timing cues of one phrase: " at ", " on ", ", ". */
const PHRASE_GAP = 4;
const STRONG_ANCHOR = /^(?:due|deadline|no\s+later\s+than|not\s+later\s+than|closes?)$/i;
const SELF_ANCHORED = /\b(?:after|before)$/i;

interface DeadlinePhrase { readonly start: number; readonly end: number; readonly cues: readonly Cue[] }

const isAnchor = (c: Cue): boolean => c.kind === 'anchor' || (c.kind === 'relative' && SELF_ANCHORED.test(c.text));
/** A cue that names an actual time: a weekday, date, clock time, relative time or a course event (not "the deadline"). */
const isTiming = (c: Cue): boolean =>
  c.kind === 'weekday' || c.kind === 'date' || c.kind === 'time' || c.kind === 'relative' || c.ruleId === 'due-event';
const isStrong = (c: Cue): boolean => c.kind === 'anchor' && STRONG_ANCHOR.test(c.text);

/**
 * The deadline anchor gate. Neighbouring deadline cues form a phrase; a phrase counts when an anchor
 * ("by", "before", "on", "within", "one week after", ...) comes at or before a real timing cue, and the
 * sentence is about the reader's own work: it has an action cue or a penalty cue, or the anchor is "due"/"deadline".
 * In a heading only a "due"/"deadline" phrase counts; an optional sentence has no deadline.
 */
export function deadlinePhrases(cues: readonly Cue[], signals: SentenceSignals = {}): readonly DeadlinePhrase[] {
  if (signals.optional) return [];
  const timing = cues.filter((c) => c.category === 'deadline');
  if (timing.length === 0) return [];
  const work = !signals.heading && cues.some((c) => c.category === 'action' || c.kind === 'penalty');
  const groups: Cue[][] = [];
  let current: Cue[] = [];
  let end = -Infinity;
  for (const c of timing) {
    if (current.length > 0 && c.start > end + PHRASE_GAP) { groups.push(current); current = []; end = -Infinity; }
    current.push(c);
    end = Math.max(end, c.end);
  }
  if (current.length > 0) groups.push(current);

  const out: DeadlinePhrase[] = [];
  for (const g of groups) {
    const anchor = g.find(isAnchor);
    if (!anchor) continue;
    const real = g.filter((c) => isTiming(c) && c.start >= anchor.start);
    if (real.length === 0) continue;
    if (!work && !g.some(isStrong)) continue;
    const members = g.filter((c) => c.start >= anchor.start);
    // The phrase ends with its last timing or event cue, so a stray trailing "by" is not quoted.
    const last = Math.max(...members.filter((c) => c.kind !== 'anchor').map((c) => c.end));
    out.push({ start: anchor.start, end: last, cues: members });
  }
  return out;
}

/** The constraint cues that count: strong ones always, weak ones only in a sentence about the reader's work. */
function countedConstraints(cues: readonly Cue[], signals: SentenceSignals): Cue[] {
  if (signals.heading) return [];
  const work = signals.workContext !== false || cues.some((c) => c.category === 'action');
  return cues.filter((c) => c.category === 'constraint' && (work || STRONG_CONSTRAINT.has(c.ruleId)));
}

/**
 * Categories of one sentence, in the order action, constraint, deadline. Deadline only after the anchor gate.
 * Without `signals` every constraint cue counts (pass signalsOf(plain) for the full v2 behaviour).
 */
export function categorize(cues: readonly Cue[], signals: SentenceSignals = {}): readonly PromptCategory[] {
  return categoriesWith(cues, deadlinePhrases(cues, signals), signals);
}

function categoriesWith(cues: readonly Cue[], phrases: readonly DeadlinePhrase[], signals: SentenceSignals): PromptCategory[] {
  const out: PromptCategory[] = [];
  if (!signals.heading && !signals.optional && cues.some((c) => c.category === 'action')) out.push('action');
  if (countedConstraints(cues, signals).length > 0) out.push('constraint');
  if (phrases.length > 0) out.push('deadline');
  return out;
}

/** Where a sentence sits; a heading only ever carries a deadline, a question in a list is an exercise to answer. */
export interface PromptContext { readonly heading: boolean; readonly listItem: boolean }
const PROSE: PromptContext = { heading: false, listItem: false };

/** Items (one per sentence and category) and steps (one per sentence with items), in document order. */
export function analyzePrompt(
  sentences: readonly Sentence[],
  displayText: (s: Sentence) => string,
  rules: readonly CueRule[] = CUE_RULES,
  contextOf: (s: Sentence) => PromptContext = () => PROSE,
): PromptAnalysis {
  const items: PromptItem[] = [];
  const steps: PromptStep[] = [];
  for (const s of sentences) {
    const ctx = contextOf(s);
    const signals: SentenceSignals = { ...signalsOf(s.plain), heading: ctx.heading };
    const cues = [...findCues(s.plain, rules)];
    const trimmed = s.plain.trimEnd();
    if (ctx.listItem && !ctx.heading && trimmed.endsWith('?')) {
      const at = trimmed.length - 1;
      cues.push({ ruleId: 'act-list-question', category: 'action', kind: 'question', start: at, end: at + 1, text: '?' });
    }
    const phrases = ctx.heading ? deadlinePhrases(cues, signals).filter((p) => p.cues.some(isStrong)) : deadlinePhrases(cues, signals);
    const categories = categoriesWith(cues, phrases, signals);
    if (categories.length === 0) continue;
    const when = phrases.length > 0 ? phrases.map((p) => s.plain.slice(p.start, p.end)).join(' \u00B7 ') : null;
    const text = displayText(s);
    const constraintCues = countedConstraints(cues, signals);
    const ids: PromptItemId[] = [];
    for (const category of CATEGORY_ORDER) {
      if (!categories.includes(category)) continue;
      const evidence = category === 'deadline' ? phrases.flatMap((p) => p.cues)
        : category === 'constraint' ? constraintCues
          : cues.filter((c) => c.category === 'action');
      const id: PromptItemId = `p${items.length + 1}`;
      ids.push(id);
      items.push({ id, category, sentenceId: s.id, text, cues: evidence, when: category === 'deadline' ? when : null });
    }
    const stepId: PromptStepId = `t${steps.length + 1}`;
    steps.push({ id: stepId, sentenceId: s.id, itemIds: ids, categories, text, when });
  }
  return { items, steps };
}
