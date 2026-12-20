/**
 * PromptClear: deterministic cue rules that sort a prompt's sentences into actions, constraints and deadlines.
 * Every item keeps its evidence (the cues) and its source sentence. No date math, no inference beyond the rules.
 *
 * FROZEN for the held-out evaluation: see docs/PROMPT_EVAL.md. Rules were written from the in-sample labels
 * (src/samples/{calculus_pset,physics_lab,oer_chapter}.labels.json) and general assignment language only.
 */
import type {
  Cue, CueKind, CueRule, PromptAnalysis, PromptCategory, PromptItem, PromptItemId, PromptStep, PromptStepId, Sentence,
} from './types.ts';

/** Task verbs (base form) that start an instruction. Expository verbs (suppose, notice, let, imagine, consider) are left out on purpose. */
const VERBS = [
  'analyse', 'analyze', 'answer', 'apply', 'approximate', 'argue', 'assess', 'attach', 'bring', 'calculate', 'cancel',
  'check', 'choose', 'cite', 'classify', 'collect', 'combine', 'compare', 'compile', 'complete', 'compose', 'compute',
  'conduct', 'construct', 'contrast', 'convert', 'create', 'critique', 'decide', 'define', 'demonstrate', 'derive',
  'describe', 'design', 'determine', 'develop', 'discuss', 'document', 'draft', 'draw', 'edit', 'email', 'ensure',
  'estimate', 'evaluate', 'examine', 'expand', 'explain', 'explore', 'express', 'factor', 'fill', 'find', 'formulate',
  'give', 'graph', 'hand', 'identify', 'illustrate', 'include', 'indicate', 'interpret', 'investigate', 'justify',
  'label', 'list', 'locate', 'make', 'mark', 'match', 'measure', 'name', 'organise', 'organize', 'outline', 'perform',
  'plan', 'plot', 'post', 'predict', 'prepare', 'present', 'produce', 'propose', 'prove', 'provide', 'rank', 'rate',
  'read', 'record', 'reflect', 'repeat', 'report', 'research', 'respond', 'review', 'revise', 'rewrite', 'round',
  'score', 'select', 'send', 'show', 'simplify', 'sketch', 'solve', 'specify', 'state', 'submit', 'summarise',
  'summarize', 'support', 'tabulate', 'take', 'test', 'trace', 'translate', 'turn', 'type', 'upload', 'use', 'verify',
  'weigh', 'write',
].join('|');
const WORD_END = String.raw`(?![\p{L}\p{N}'\u2019-])`;
const NUM_WORD = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|hundred';

const rule = (id: string, category: PromptCategory, kind: CueKind, source: string, flags = 'giu'): CueRule =>
  ({ id, category, kind, pattern: new RegExp(source, flags) });

/**
 * The cue rules. A rule with a capture group reports only group 1, which must end the match
 * (used to point an imperative cue at its verb rather than at the lead-in clause).
 */
export const CUE_RULES: readonly CueRule[] = [
  // ── action ──
  // Sentence-initial verb, after an optional "Label:" (list items), a lead-in clause ending in a comma, and a linking adverb.
  rule('act-imperative', 'action', 'imperative',
    String.raw`^(?:[^,;:?!]{1,40}:\s+)?(?:[^,;:?!]{1,80},\s+)?(?:(?:then|next|now|also|finally|first|second|third|lastly|please|and)\s+)?(${VERBS})${WORD_END}`),
  // The reader as the subject of a directive: "you will design", "each person must write up".
  rule('act-directive', 'action', 'obligation-verb',
    String.raw`\b(?:you|each (?:student|person|group|team|of you)|every (?:student|person)|all students|students|your (?:group|team|partner))\s+(?:will|must|should|need to|needs to|have to|has to|(?:are|is) (?:required|expected|asked) to)\s+(?:also\s+)?(?:${VERBS}|carry|work|keep|meet)${WORD_END}`),

  // ── constraint ──
  rule('con-obligation', 'constraint', 'obligation',
    String.raw`\b(?:must|(?:is|are) required|required to|needs? (?:a|an|to)|ha(?:ve|s) to|(?:is|are) expected to)\b`),
  rule('con-prohibition', 'constraint', 'prohibition',
    String.raw`\b(?:not (?:be )?(?:permitted|allowed)|may not|must not|do not|don't|never|without|rather than|instead of|prohibited|forbidden|only(?! if)|no\s+(?!longer\b|matter\b|doubt\b)[\p{L}][\p{L}-]*)\b`),
  rule('con-quantity', 'constraint', 'quantity',
    String.raw`\b(?:at least|at most|no more than|no fewer than|no less than|fewer than|up to|(?:a )?minimum of|(?:a )?maximum of|not (?:to )?exceed|exceeds?|or fewer|between \d[\d,.]* (?:\p{L}+ )?and \d)\b`),
  rule('con-count', 'constraint', 'quantity',
    String.raw`\b(?:\d[\d,]*|${NUM_WORD})(?:-| | or (?:\d[\d,]*|${NUM_WORD}) )(?:words?|pages?|sentences?|paragraphs?|slides?|characters?|sources?|references?|citations?|figures?|decimal places|places)\b`),
  rule('con-format', 'constraint', 'format',
    String.raw`\b(?:single PDF|PDF|docx?|file format|APA|MLA|IEEE|double-spaced|single-spaced|font|margins?|typed|handwritten|by hand|in (?:pen|pencil|ink)|with (?:the )?(?:correct |appropriate |proper )?units|significant figures|decimal places|exact answers?|course portal|portal|by email|via email)\b`),
  rule('con-citation', 'constraint', 'citation',
    String.raw`\b(?:cite|cited|citing|citations?|bibliograph\p{L}*|references? list|works cited|sources?)\b`),
  rule('con-presentation', 'constraint', 'presentation',
    String.raw`\b(?:captions?|error bars?|axis labels?|label(?:l)?ed axes|legend|title page|table of contents)\b`),
  rule('con-penalty', 'constraint', 'penalty',
    String.raw`\b(?:late|penalt(?:y|ies)|deduct(?:ed|ion|ions)?|los(?:e|es|t)|percent|\d+\s?%|(?:not|never) (?:be )?(?:graded|accepted)|cannot be (?:graded|accepted)|(?:is|are) not (?:graded|accepted)|no\s+(?:\p{L}+\s+){1,3}(?:is|are|will be)\s+(?:graded|accepted)|no (?:credit|points)|zero (?:credit|points)|earns? (?:at most|no|zero)|partial credit)\b`),
  rule('con-collaboration', 'constraint', 'collaboration',
    String.raw`\b(?:collaborat\p{L}*|discuss\p{L}* (?:\p{L}+ ){0,3}with|work (?:together|alone|independently|individually|in (?:pairs|groups|teams))|on your own|(?:your|their|his|her) own (?:words|work|solutions?|answers?|code|analysis)|individually|independently|(?:lab )?partners?|academic integrity|honor code|plagiar\p{L}*|cop(?:y|ied|ying) (?:from|another)|share (?:your )?(?:answers|solutions|code))\b`),

  // ── deadline (timing cues; categorize() keeps them only behind an anchor, see the gate below) ──
  rule('due-anchor', 'deadline', 'anchor',
    String.raw`\b(?:by|before|due(?:\s+(?:on|by|at|before))?|no\s+later\s+than|not\s+later\s+than|until|till|after|within|prior\s+to|on\s+or\s+before|deadline\s+(?:is|of))\b`),
  rule('due-weekday', 'deadline', 'weekday',
    String.raw`\b(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)days?|[Tt]oday|[Tt]onight|[Tt]omorrow)\b|\b(?:Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)\.(?=\s)`, 'gu'),
  rule('due-date', 'deadline', 'date',
    String.raw`\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?\b|\b(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.\s*\d{1,2}\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b|\b[Ww]eek\s+\d{1,2}\b|\bthe\s+\d{1,2}(?:st|nd|rd|th)\b`, 'gu'),
  rule('due-time', 'deadline', 'time',
    String.raw`\b\d{1,2}(?::\d{2})?\s?(?:a\.m\.|p\.m\.)|\b\d{1,2}(?::\d{2})?\s?[AaPp][Mm]\b|\b\d{1,2}:\d{2}\b|\b(?:noon|midnight|morning|afternoon|evening)\b`, 'gu'),
  rule('due-relative', 'deadline', 'relative',
    String.raw`\b(?:\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen|twenty-four|forty-eight|seventy-two)\s+(?:(?:business|school|calendar)\s+)?(?:hours?|days?|weeks?)(?:\s+(?:after|before|from))?\b|\b(?:the\s+)?end\s+of\s+(?:the\s+)?(?:day|week|class|lecture|lab|term|semester|quarter|session)\b|\bnext\s+(?:week|class|lecture|lab|session|meeting)\b`),
  rule('due-event', 'deadline', 'event',
    String.raw`\b(?:the|your|each|our|this|next)\s+(?:(?:scheduled|next|first|last|final|upcoming|weekly)\s+)?(?:lab\s+session|lab\s+period|lab|class(?:\s+(?:session|period|meeting))?|lecture|recitation|discussion\s+section|section\s+meeting|section|tutorial|exam|midterm|final\s+exam|quiz)(?:\s+(?:begins|starts|ends|meets))?\b`),
  rule('due-event-ref', 'deadline', 'event',
    String.raw`\b(?:the|your|each|this)\s+(?:(?:draft|final|report|project|submission|original)\s+)?(?:deadline|due\s+date)\b`),
];

const CATEGORY_ORDER: readonly PromptCategory[] = ['action', 'constraint', 'deadline'];

/** All cues in `plain`, sorted by start then end. Total: bad input gives []. */
export function findCues(plain: string, rules: readonly CueRule[] = CUE_RULES): readonly Cue[] {
  if (typeof plain !== 'string' || plain === '') return [];
  const out: Cue[] = [];
  for (const r of rules) {
    // Reuse the rule's own global regex (compiling 19 patterns per sentence dominated the cost); lastIndex is reset around use.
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
const STRONG_ANCHOR = /^(?:due|deadline|no\s+later\s+than|not\s+later\s+than)/i;
const SELF_ANCHORED = /\b(?:after|before)$/i;

interface DeadlinePhrase { readonly start: number; readonly end: number; readonly cues: readonly Cue[] }

const isAnchor = (c: Cue): boolean => c.kind === 'anchor' || (c.kind === 'relative' && SELF_ANCHORED.test(c.text));
/** A cue that names an actual time: a weekday, date, clock time, relative time or a course event (not "the deadline"). */
const isTiming = (c: Cue): boolean =>
  c.kind === 'weekday' || c.kind === 'date' || c.kind === 'time' || c.kind === 'relative' || c.ruleId === 'due-event';

/**
 * The deadline anchor gate. Neighbouring deadline cues form a phrase; a phrase counts when an anchor
 * ("by", "before", "within", "one week after", ...) comes at or before a real timing cue, and the
 * sentence is about the reader's own work: it has an action cue or a penalty cue, or the anchor is "due"/"deadline".
 */
export function deadlinePhrases(cues: readonly Cue[]): readonly DeadlinePhrase[] {
  const timing = cues.filter((c) => c.category === 'deadline');
  if (timing.length === 0) return [];
  const work = cues.some((c) => c.category === 'action' || c.kind === 'penalty');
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
    if (!work && !g.some((c) => c.kind === 'anchor' && STRONG_ANCHOR.test(c.text))) continue;
    const members = g.filter((c) => c.start >= anchor.start);
    // The phrase ends with its last timing or event cue, so a stray trailing "by" is not quoted.
    const last = Math.max(...members.filter((c) => c.kind !== 'anchor').map((c) => c.end));
    out.push({ start: anchor.start, end: last, cues: members });
  }
  return out;
}

/** Categories of one sentence, in the order action, constraint, deadline. Deadline only after the anchor gate. */
export function categorize(cues: readonly Cue[]): readonly PromptCategory[] {
  return categoriesWith(cues, deadlinePhrases(cues));
}

function categoriesWith(cues: readonly Cue[], phrases: readonly DeadlinePhrase[]): PromptCategory[] {
  const out: PromptCategory[] = [];
  if (cues.some((c) => c.category === 'action')) out.push('action');
  if (cues.some((c) => c.category === 'constraint')) out.push('constraint');
  if (phrases.length > 0) out.push('deadline');
  return out;
}

/** Where a sentence sits; headings are never analyzed, a question in a list is an exercise to answer. */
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
    if (ctx.heading) continue;
    const cues = [...findCues(s.plain, rules)];
    const trimmed = s.plain.trimEnd();
    if (ctx.listItem && trimmed.endsWith('?')) {
      const at = trimmed.length - 1;
      cues.push({ ruleId: 'act-list-question', category: 'action', kind: 'question', start: at, end: at + 1, text: '?' });
    }
    const phrases = deadlinePhrases(cues);
    const categories = categoriesWith(cues, phrases);
    if (categories.length === 0) continue;
    const when = phrases.length > 0 ? phrases.map((p) => s.plain.slice(p.start, p.end)).join(' \u00B7 ') : null;
    const text = displayText(s);
    const ids: PromptItemId[] = [];
    for (const category of CATEGORY_ORDER) {
      if (!categories.includes(category)) continue;
      const evidence = category === 'deadline'
        ? phrases.flatMap((p) => p.cues)
        : cues.filter((c) => c.category === category);
      const id: PromptItemId = `p${items.length + 1}`;
      ids.push(id);
      items.push({ id, category, sentenceId: s.id, text, cues: evidence, when: category === 'deadline' ? when : null });
    }
    const stepId: PromptStepId = `t${steps.length + 1}`;
    steps.push({ id: stepId, sentenceId: s.id, itemIds: ids, categories, text, when });
  }
  return { items, steps };
}
