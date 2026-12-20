/**
 * buildPack: Markdown + LaTeX -> PackDocument (PLAN §5 "buildPack pipeline"). Total, pure, deterministic.
 * Glossary terms become TermRuns inside sentence runs; PromptClear runs over every non-heading sentence.
 */
import type {
  Block, BlockId, CardPart, CardRun, GlossaryHit, GlossaryHitId, GlossaryUse, InlineRun, LexiconDomain, LexiconEntry, LexiconMatcher, ListItem,
  MathExpression, MathId, MdBlock, MdRun, PackDocument, PackOptions, PackStats, PackWarning, PromptAnalysis, RawMath, Sentence,
  SentenceId, SourceSpan,
} from './types.ts';
import { MATH_PLACEHOLDER, countWords, lineOf, normalizeSource, packHash, utf8ByteLength } from './text.ts';
import { parseMarkdown } from './markdown.ts';
import { parseMath, walkMath } from './mathTree.ts';
import { speak } from './mathSpeech.ts';
import { splitSentences } from './segment.ts';
import { LEXICON, compileLexicon, findTerms } from './lexicon.ts';
import { CUE_RULES, analyzePrompt } from './promptClear.ts';

const DEFAULT_MAX_CHARS = 200_000;
const DEFAULT_TITLE = 'Study Pack';
const MAX_LABEL = 200;
const DEFAULT_MATCHER = compileLexicon(LEXICON);
const EMPTY_PROMPT: PromptAnalysis = { items: [], steps: [] };
const MSG_INTERNAL = 'ClearPack hit an internal error while reading this text, so it is shown as one plain paragraph.';

/** One run placed in the analysis string `plain` of its block. */
interface Placed { readonly run: MdRun; readonly from: number; readonly to: number; readonly mathId: MathId | null }

/** Mutable counters and outputs shared by one build. */
interface Build {
  readonly text: string;
  readonly math: MathExpression[];
  readonly warnings: PackWarning[];
  readonly matcher: LexiconMatcher;
  /** Entry ids that may not be defined in this document (needsContext terms whose domain it does not show). */
  readonly blocked: ReadonlySet<string>;
  readonly hits: GlossaryHit[];
  readonly seen: Set<string>;
  readonly glossaryInHeadings: boolean;
  blockCount: number;
  sentenceCount: number;
}

function nextBlockId(b: Build): BlockId {
  b.blockCount++;
  return `b${b.blockCount}`;
}

function addMath(b: Build, raw: RawMath): MathId {
  const id: MathId = `m${b.math.length + 1}`;
  const { root, issues } = parseMath(raw.source, id);
  let nodeCount = 0;
  walkMath(root, () => { nodeCount++; });
  b.math.push({ id, display: raw.display, source: raw.source, span: raw.span, root, speech: speak(root), nodeCount, issues });
  for (const issue of issues) {
    const span = { start: raw.span.start + issue.span.start, end: raw.span.start + issue.span.end };
    b.warnings.push({
      code: `math-${issue.reason}`, severity: 'warning', message: issue.message, span, line: lineOf(b.text, span.start), mathId: id,
    });
  }
  return id;
}

/**
 * Source offset of plain offset `k` (start side) or of the end of plain char `k - 1` (end side).
 * Searches from `from`, the caller's cursor, so a block's sentences cost O(runs + sentences) in total.
 */
function toSource(placed: readonly Placed[], from: number, k: number, side: 'start' | 'end'): number {
  for (let i = from; i < placed.length; i++) {
    const p = placed[i] as Placed;
    if (p.from > k) break;
    const inside = side === 'start' ? k >= p.from && k < p.to : k > p.from && k <= p.to;
    if (!inside) continue;
    if (p.run.kind === 'math') return side === 'start' ? p.run.math.span.start : p.run.math.span.end;
    return p.run.src + (k - p.from);
  }
  return 0;
}

/** Splits one block's runs into sentences; runs are cut at sentence edges. */
function sentencesOf(b: Build, blockId: BlockId, runs: readonly MdRun[], glossary = true): Sentence[] {
  const placed: Placed[] = [];
  let plain = '';
  for (const run of runs) {
    const piece = run.kind === 'math' ? MATH_PLACEHOLDER : run.text;
    placed.push({ run, from: plain.length, to: plain.length + piece.length, mathId: run.kind === 'math' ? addMath(b, run.math) : null });
    plain += piece;
  }
  // placed[] is sorted by offset and sentence spans arrive in order, so one forward cursor serves both loops.
  let cursor = 0;
  return splitSentences(plain).map((span): Sentence => {
    while (cursor < placed.length && (placed[cursor] as Placed).to <= span.start) cursor++;
    const out: InlineRun[] = [];
    for (let j = cursor; j < placed.length; j++) {
      const p = placed[j] as Placed;
      if (p.from >= span.end) break;
      const from = Math.max(p.from, span.start);
      const to = Math.min(p.to, span.end);
      if (from >= to) continue;
      const { strong, em } = p.run;
      if (p.run.kind === 'math' && p.mathId !== null) out.push({ kind: 'math', mathId: p.mathId, strong, em });
      else if (p.run.kind === 'text') out.push({ kind: 'text', text: p.run.text.slice(from - p.from, to - p.from), strong, em });
    }
    b.sentenceCount++;
    const id: SentenceId = `s${b.sentenceCount}`;
    const source: SourceSpan = { start: toSource(placed, cursor, span.start, 'start'), end: toSource(placed, cursor, span.end, 'end') };
    const text = plain.slice(span.start, span.end);
    return { id, blockId, span: source, plain: text, runs: glossary ? applyTerms(b, id, text, out) : out };
  });
}

/**
 * Splits text runs at glossary matches. A match must lie inside one text run (a term split by emphasis or
 * math is left alone). Hits are numbered in document order; the first hit of each entry has first: true.
 */
function applyTerms(b: Build, sentenceId: SentenceId, plain: string, runs: readonly InlineRun[]): InlineRun[] {
  const terms = findTerms(plain, b.matcher);
  if (terms.length === 0) return [...runs];
  const out: InlineRun[] = [];
  let pos = 0;
  let t = 0;
  for (const run of runs) {
    const from = pos;
    const to = pos + (run.kind === 'math' ? 1 : run.text.length);
    pos = to;
    if (run.kind !== 'text') { out.push(run); continue; }
    let cursor = from;
    while (t < terms.length) {
      const m = terms[t];
      if (m === undefined || m.end > to) break;
      t++;
      if (m.start < from || b.blocked.has(m.entryId)) continue;
      if (m.start > cursor) out.push({ ...run, text: run.text.slice(cursor - from, m.start - from) });
      const first = !b.seen.has(m.entryId);
      if (first) b.seen.add(m.entryId);
      const hitId: GlossaryHitId = `g${b.hits.length + 1}`;
      b.hits.push({ id: hitId, entryId: m.entryId, sentenceId, start: m.start, end: m.end, text: m.text, first });
      out.push({ kind: 'term', text: run.text.slice(m.start - from, m.end - from), entryId: m.entryId, hitId, first, strong: run.strong, em: run.em });
      cursor = m.end;
    }
    if (cursor < to) out.push({ ...run, text: run.text.slice(cursor - from) });
  }
  return out;
}

function toBlock(b: Build, md: MdBlock): Block {
  switch (md.kind) {
    case 'heading': {
      const id = nextBlockId(b);
      return { kind: 'heading', id, span: md.span, level: md.level, sentences: sentencesOf(b, id, md.runs, b.glossaryInHeadings) };
    }
    case 'paragraph': {
      const id = nextBlockId(b);
      return { kind: 'paragraph', id, span: md.span, sentences: sentencesOf(b, id, md.runs) };
    }
    case 'list': {
      const id = nextBlockId(b);
      const items = md.items.map((it): ListItem => {
        const itemId = nextBlockId(b);
        return { id: itemId, span: it.span, sentences: sentencesOf(b, itemId, it.runs) };
      });
      return { kind: 'list', id, span: md.span, ordered: md.ordered, start: md.start, items };
    }
    case 'math': {
      const id = nextBlockId(b);
      return { kind: 'math', id, span: md.span, mathId: addMath(b, md.math) };
    }
    case 'rule':
      return { kind: 'rule', id: nextBlockId(b), span: md.span };
    case 'card': {
      const id = nextBlockId(b);
      return { kind: 'card', id, span: md.span, question: cardRuns(b, md.question), body: md.body.flatMap((part) => cardPart(b, part)) };
    }
  }
}

/**
 * Card text keeps its math (registered like any other, so it renders and warns) but gets no sentence ids and
 * no glossary terms: self-check questions and answers are study aids, never assignment steps.
 */
function cardRuns(b: Build, runs: readonly MdRun[]): CardRun[] {
  return runs.map((r): CardRun => (r.kind === 'math'
    ? { kind: 'math', mathId: addMath(b, r.math), strong: r.strong, em: r.em }
    : { kind: 'text', text: r.text, strong: r.strong, em: r.em }));
}

function cardPart(b: Build, md: MdBlock): CardPart[] {
  switch (md.kind) {
    case 'heading':
    case 'paragraph': return [{ kind: 'p', runs: cardRuns(b, md.runs) }];
    case 'list': return [{ kind: 'list', ordered: md.ordered, items: md.items.map((it) => cardRuns(b, it.runs)) }];
    case 'math': return [{ kind: 'math', mathId: addMath(b, md.math) }];
    case 'rule':
    case 'card': return [];
  }
}

function sentencesOfBlocks(blocks: readonly Block[]): Sentence[] {
  const out: Sentence[] = [];
  for (const block of blocks) {
    if (block.kind === 'heading' || block.kind === 'paragraph') out.push(...block.sentences);
    else if (block.kind === 'list') for (const it of block.items) out.push(...it.sentences);
  }
  return out;
}

function statsOf(source: string, blocks: readonly Block[], math: readonly MathExpression[], warnings: number,
  hits: readonly GlossaryHit[], glossary: readonly GlossaryUse[], prompt: PromptAnalysis): PackStats {
  const count = (c: string): number => prompt.items.filter((i) => i.category === c).length;
  const sentences = sentencesOfBlocks(blocks);
  return {
    sourceChars: source.length, sourceBytes: utf8ByteLength(source),
    blocks: blocks.length, sentences: sentences.length,
    words: sentences.reduce((n, s) => n + countWords(s.plain), 0),
    math: math.length, mathDisplay: math.filter((m) => m.display).length,
    mathNodes: math.reduce((n, m) => n + m.nodeCount, 0), mathWithIssues: math.filter((m) => m.issues.length > 0).length,
    glossaryHits: hits.length, glossaryTerms: glossary.length,
    actions: count('action'), constraints: count('constraint'), deadlines: count('deadline'), warnings,
  };
}

/**
 * A one-line label from an option (title, attribution): the same character cleanup as the Markdown
 * (controls and lone surrogates become U+FFFD), whitespace collapsed, at most `max` characters.
 */
export function cleanLabel(value: string, max: number): string {
  return normalizeSource(value, max).text.replace(/\s+/g, ' ').trim();
}

const bySpan = (a: PackWarning, b: PackWarning): number =>
  (a.span?.start ?? Number.MAX_SAFE_INTEGER) - (b.span?.start ?? Number.MAX_SAFE_INTEGER);

export function buildPack(markdown: string, options?: PackOptions): PackDocument {
  const source = typeof markdown === 'string' ? markdown : '';
  let text = '';
  try {
    const opts = options ?? {};
    const max = typeof opts.maxChars === 'number' && opts.maxChars >= 0 ? Math.floor(opts.maxChars) : DEFAULT_MAX_CHARS;
    const normalized = normalizeSource(source, max);
    text = normalized.text;

    const md = parseMarkdown(text);
    const lexicon = Array.isArray(opts.lexicon) ? opts.lexicon : LEXICON;
    const matcher = Array.isArray(opts.lexicon) ? compileLexicon(opts.lexicon) : DEFAULT_MATCHER;
    const b: Build = {
      text, math: [], warnings: [], matcher, blocked: contextBlocked(md.blocks, text, matcher, lexicon), hits: [], seen: new Set(),
      glossaryInHeadings: opts.glossaryInHeadings === true,
      blockCount: 0, sentenceCount: 0,
    };
    const blocks = md.blocks.map((block) => toBlock(b, block));
    const warnings = [...md.warnings, ...b.warnings].sort(bySpan);
    if (normalized.truncated) {
      warnings.push({
        code: 'md-input-truncated', severity: 'warning',
        message: `The text was longer than ${max.toLocaleString('en-US')} characters, so the end was cut off.`,
        span: null, line: lineOf(text, text.length), mathId: null,
      });
    }

    const firstHeading = blocks.find((x) => x.kind === 'heading');
    const headingTitle = firstHeading && firstHeading.kind === 'heading'
      ? firstHeading.sentences.map((s) => sentenceDisplayText(s, b.math)).join(' ').trim() : '';
    const given = typeof opts.title === 'string' ? cleanLabel(opts.title, MAX_LABEL) : '';
    const title = given || headingTitle || DEFAULT_TITLE;

    const glossary = glossaryOf(b.hits, Array.isArray(opts.lexicon) ? opts.lexicon : LEXICON);
    const prompt = promptOf(blocks, b.math, Array.isArray(opts.cueRules) ? opts.cueRules : CUE_RULES);
    return {
      schemaVersion: 1, packId: packHash(text), title, blocks, math: b.math,
      glossaryHits: b.hits, glossary, prompt,
      warnings, stats: statsOf(source, blocks, b.math, warnings.length, b.hits, glossary, prompt),
    };
  } catch {
    return internalErrorDoc(source, text);
  }
}

/**
 * needsContext entries ("limit", "period", "domain", "factor", ...) are everyday words in an essay prompt.
 * They are defined only when the document shows their domain: it contains math (which opens math and physics),
 * or another, unambiguous term of the same domain appears ("significant figures" opens physics too).
 */
function contextBlocked(blocks: readonly MdBlock[], text: string, matcher: LexiconMatcher, lexicon: readonly LexiconEntry[]): ReadonlySet<string> {
  const ambiguous = lexicon.filter((e) => e.needsContext);
  if (ambiguous.length === 0) return new Set();
  const byId = new Map(lexicon.map((e) => [e.id, e]));
  const shown = new Set<LexiconDomain>();
  const runsHaveMath = (runs: readonly MdRun[]): boolean => runs.some((r) => r.kind === 'math');
  const hasMath = blocks.some((bl) => bl.kind === 'math'
    || ((bl.kind === 'paragraph' || bl.kind === 'heading') && runsHaveMath(bl.runs))
    || (bl.kind === 'list' && bl.items.some((it) => runsHaveMath(it.runs))));
  if (hasMath) { shown.add('math'); shown.add('physics'); }
  for (const hit of findTerms(text, matcher)) {
    const entry = byId.get(hit.entryId);
    if (entry && !entry.needsContext) shown.add(entry.domain);
  }
  if (shown.has('lab')) shown.add('physics');
  return new Set(ambiguous.filter((e) => !shown.has(e.domain)).map((e) => e.id));
}

/** One glossary row per entry used, in order of first appearance. */
function glossaryOf(hits: readonly GlossaryHit[], lexicon: readonly LexiconEntry[]): GlossaryUse[] {
  const byId = new Map(lexicon.map((e) => [e.id, e]));
  const rows = new Map<string, GlossaryHitId[]>();
  for (const h of hits) {
    const ids = rows.get(h.entryId);
    if (ids) ids.push(h.id); else rows.set(h.entryId, [h.id]);
  }
  const out: GlossaryUse[] = [];
  for (const [entryId, hitIds] of rows) {
    const entry = byId.get(entryId);
    if (entry) out.push({ entryId, term: entry.term, definition: entry.definition, hitIds });
  }
  return out;
}

/** PromptClear over every sentence; headings are skipped and list items are marked. */
function promptOf(blocks: readonly Block[], math: readonly MathExpression[], rules: NonNullable<PackOptions['cueRules']>): PromptAnalysis {
  const headings = new Set<SentenceId>();
  const listed = new Set<SentenceId>();
  for (const block of blocks) {
    if (block.kind === 'heading') for (const s of block.sentences) headings.add(s.id);
    else if (block.kind === 'list') for (const it of block.items) for (const s of it.sentences) listed.add(s.id);
  }
  return analyzePrompt(sentencesOfBlocks(blocks), (s) => sentenceDisplayText(s, math), rules,
    (s) => ({ heading: headings.has(s.id), listItem: listed.has(s.id) }));
}

/** The one-paragraph document returned when the pipeline fails. Built only from total helpers. */
function internalErrorDoc(source: string, normalized: string): PackDocument {
  const raw = (normalized || source.slice(0, DEFAULT_MAX_CHARS).replace(/\r\n?/g, '\n').replace(/\uFFFC/g, '\uFFFD'));
  const t = raw.trim();
  const start = raw.length - raw.trimStart().length;
  const span = { start, end: start + t.length };
  const blocks: Block[] = t === '' ? [] : [{
    kind: 'paragraph', id: 'b1', span,
    sentences: [{ id: 's1', blockId: 'b1', span, plain: t, runs: [{ kind: 'text', text: t, strong: false, em: false }] }],
  }];
  const warnings: PackWarning[] = [{ code: 'pack-internal-error', severity: 'warning', message: MSG_INTERNAL, span: null, line: null, mathId: null }];
  return {
    schemaVersion: 1, packId: packHash(raw), title: DEFAULT_TITLE, blocks, math: [],
    glossaryHits: [], glossary: [], prompt: EMPTY_PROMPT,
    warnings, stats: statsOf(source, blocks, [], warnings.length, [], [], EMPTY_PROMPT),
  };
}

/** Every sentence in document order: headings, paragraphs and list items. */
export function allSentences(doc: PackDocument): readonly Sentence[] {
  return sentencesOfBlocks(doc.blocks);
}

export function mathById(doc: PackDocument, id: MathId): MathExpression | null {
  return findMath(doc.math, id);
}

function findMath(math: readonly MathExpression[], id: MathId): MathExpression | null {
  const n = Number(id.slice(1));
  const direct = Number.isInteger(n) ? math[n - 1] : undefined;
  return direct?.id === id ? direct : math.find((m) => m.id === id) ?? null;
}

/** The sentence as plain words, each math replaced by its speech. */
export function sentenceDisplayText(sentence: Sentence, math: readonly MathExpression[]): string {
  return sentence.runs.map((r) => (r.kind === 'math' ? findMath(math, r.mathId)?.speech ?? 'math' : r.text)).join('');
}
