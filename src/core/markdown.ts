/**
 * Markdown subset -> MdBlock[] (PLAN §6 "Markdown"): ATX headings, paragraphs, single-level lists,
 * thematic breaks, $$ display math, **strong** / *em*, pandoc-rule $inline$ math, backslash escapes,
 * and ":::check Question" … ":::" self-check cards. Everything else stays literal text (render.ts escapes it). Total: never throws.
 *
 * Offset invariant (pack.ts maps sentence offsets through it): in every text run, text[i] is
 * source[src + i], except that a space may stand for the line break where two lines were joined.
 * Runs are cut at every other jump in the source (escapes, indentation), so the mapping stays exact.
 */
import type {
  HeadingLevel, MdBlock, MdListItem, MdParseResult, MdRun, PackWarning, RawMath, SourceSpan,
  WarningCode, WarningSeverity,
} from './types.ts';
import { lineOf } from './text.ts';

interface Line { readonly start: number; readonly text: string }
/** A trimmed slice of one line. Block content is a list of pieces joined by single spaces. */
interface Piece { readonly start: number; readonly text: string }
interface Marker {
  readonly ordered: boolean; readonly num: number; readonly at: number; readonly markEnd: number;
  readonly contentCol: number; readonly content: Piece;
}
type Display =
  | { readonly kind: 'single'; readonly at: number; readonly end: number; readonly math: RawMath }
  | { readonly kind: 'open'; readonly at: number };
interface Atom { readonly ch: string; readonly at: number; readonly math: RawMath | null }
/** A run of * or _ ; atoms outside [lo, hi) were consumed as emphasis markup. */
interface Delim { readonly ch: string; readonly start: number; readonly end: number; lo: number; hi: number; readonly open: boolean; readonly close: boolean }

const MSG_UNCLOSED = 'Display math that opens with $$ has no closing $$, so it is shown as plain text. Close it with $$ before the next blank line.';
const MSG_HTML = 'This block contains text that looks like HTML. It is shown as plain text and never runs as code.';
const MSG_FALLBACK = 'This text could not be read as Markdown, so it is shown as plain text.';
const MSG_UNCLOSED_CARD = 'A self-check card that opens with :::check has no closing ::: line, so its first line is shown as plain text. Put ::: on its own line after the answer.';

const HEADING = /^#{1,6}(?=[ \t]|$)/;
const RULE = /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
/** List markers: "-", "*", "+", "1." / "1)", and bullet glyphs pasted from Word, PDFs and web pages. */
const MARKER = /^([-*+\u2022\u25E6\u25AA\u25AB\u2023\u25CF\u25CB\u25A0\u25A1\u25BA\u27A2\u2043]|(\d{1,9})[.)])[ \t]+/;
/** Self-check cards: ":::check Question" opens, a line of exactly ":::" closes. */
const CARD_OPEN = ':::check';
const CARD_CLOSE = /^:::$/;
const ESCAPABLE = /^[!-\/:-@\[-`{-~]$/;
const HTMLISH = /<[A-Za-z\/!?]/;

const isSpace = (c: string): boolean => c !== '' && /\s/.test(c);
const isDigit = (c: string): boolean => c >= '0' && c <= '9';
const isAlnum = (c: string): boolean => /[\p{L}\p{N}]/u.test(c);

export function parseMarkdown(source: string): MdParseResult {
  const text = typeof source === 'string' ? source : '';
  const warnings: PackWarning[] = [];
  try {
    return { blocks: parseBlocks(text, warnings), warnings };
  } catch {
    const t = text.trim();
    const start = text.length - text.trimStart().length;
    const blocks: MdBlock[] = t === '' ? [] : [{
      kind: 'paragraph', span: { start, end: start + t.length },
      runs: [{ kind: 'text', text: t, strong: false, em: false, src: start }],
    }];
    return { blocks, warnings: [warn(text, 'md-unsupported-syntax', 'warning', MSG_FALLBACK, { start: 0, end: text.length })] };
  }
}

function warn(source: string, code: WarningCode, severity: WarningSeverity, message: string, span: SourceSpan): PackWarning {
  return { code, severity, message, span, line: lineOf(source, span.start), mathId: null };
}

// ── blocks ──

function parseBlocks(source: string, warnings: PackWarning[]): MdBlock[] {
  const lines: Line[] = [];
  let offset = 0;
  for (const text of source.split('\n')) {
    lines.push({ start: offset, text });
    offset += text.length + 1;
  }
  return parseLines(source, lines, warnings, false);
}

/** Blocks of `lines` (absolute offsets). Inside a card, heading lines are plain text and cards do not nest. */
function parseLines(source: string, lines: readonly Line[], warnings: PackWarning[], inCard: boolean): MdBlock[] {
  const blocks: MdBlock[] = [];
  const add = (b: MdBlock): void => {
    blocks.push(b);
    const runLists = b.kind === 'list' ? b.items.map((it) => it.runs)
      : b.kind === 'heading' || b.kind === 'paragraph' ? [b.runs] : b.kind === 'card' ? [b.question] : [];
    for (const runs of runLists) {
      const w = htmlWarning(source, runs);
      if (w) { warnings.push(w); break; }
    }
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (isBlank(line)) { i++; continue; }
    const q = inCard ? null : cardOf(line);
    if (q) { i = cardBlock(source, lines, i, q, add, warnings); continue; }
    const h = inCard ? null : headingOf(line);
    if (h) {
      if (h.content.text !== '') add({ kind: 'heading', level: h.level, span: h.span, runs: parseInline(source, [h.content]) });
      i++;
      continue;
    }
    if (isRule(line)) {
      const p = piece(line.start, line.text);
      add({ kind: 'rule', span: { start: p.start, end: pieceEnd(p) } });
      i++;
      continue;
    }
    const d = displayOf(source, line);
    if (d) { i = displayBlock(source, lines, i, d, add, warnings); continue; }
    const mk = markerOf(line);
    if (mk) { i = listBlock(source, lines, i, mk, add); continue; }
    i = paragraphBlock(source, lines, i, add);
  }
  return blocks;
}

function displayBlock(source: string, lines: readonly Line[], i: number, d: Display, add: (b: MdBlock) => void, warnings: PackWarning[]): number {
  if (d.kind === 'single') {
    add({ kind: 'math', span: { start: d.at, end: d.end }, math: d.math });
    return i + 1;
  }
  let j = i + 1;
  for (; j < lines.length && !isBlank(lines[j]!); j++) {
    const t = piece(lines[j]!.start, lines[j]!.text);
    if (!t.text.endsWith('$$') || escapedAt(t.text, t.text.length - 2)) continue;
    const close = pieceEnd(t) - 2;
    const math = rawMath(source, d.at + 2, close, true);
    if (math) add({ kind: 'math', span: { start: d.at, end: close + 2 }, math });
    else add(rawParagraph(source, lines, i, j + 1));
    return j + 1;
  }
  // Unclosed: keep the raw lines (no escapes, no emphasis) so the author sees their LaTeX verbatim.
  warnings.push(warn(source, 'md-unclosed-display-math', 'warning', MSG_UNCLOSED, { start: d.at, end: d.at + 2 }));
  add(rawParagraph(source, lines, i, j));
  return j;
}

/**
 * A card runs from its ":::check" line to the next ":::" line; its body is parsed as blocks. With no closing
 * line (or another ":::check" first) the opener stays visible as literal text, with a warning, and parsing
 * goes on with the next line, so nothing the author wrote disappears.
 */
function cardBlock(source: string, lines: readonly Line[], i: number, question: Piece, add: (b: MdBlock) => void, warnings: PackWarning[]): number {
  let j = i + 1;
  while (j < lines.length && !isCardClose(lines[j]!) && !cardOf(lines[j]!)) j++;
  const open = piece(lines[i]!.start, lines[i]!.text);
  if (j >= lines.length || !isCardClose(lines[j]!)) {
    warnings.push(warn(source, 'md-unclosed-card', 'warning', MSG_UNCLOSED_CARD, { start: open.start, end: open.start + CARD_OPEN.length }));
    add(rawParagraph(source, lines, i, i + 1));
    return i + 1;
  }
  const body = parseLines(source, lines.slice(i + 1, j), warnings, true);
  const close = piece(lines[j]!.start, lines[j]!.text);
  add({ kind: 'card', span: { start: open.start, end: pieceEnd(close) }, question: question.text === '' ? [] : parseInline(source, [question]), body });
  return j + 1;
}

function rawParagraph(source: string, lines: readonly Line[], from: number, to: number): MdBlock {
  const pieces = lines.slice(from, to).map((l) => piece(l.start, l.text)).filter((p) => p.text !== '');
  return { kind: 'paragraph', span: spanOf(pieces), runs: parseInline(source, pieces, true) };
}

function listBlock(source: string, lines: readonly Line[], i: number, first: Marker, add: (b: MdBlock) => void): number {
  const items: MdListItem[] = [];
  let mk = first;
  let pieces: Piece[] = [first.content];
  const flush = (): void => {
    const content = pieces.filter((p) => p.text !== '');
    const last = content[content.length - 1];
    items.push({ span: { start: mk.at, end: last ? pieceEnd(last) : mk.markEnd }, runs: parseInline(source, content) });
  };
  const sibling = (line: Line): Marker | null => {
    if (indentOf(line.text).cols >= mk.contentCol || headingOf(line) || isRule(line) || displayOf(source, line) || cardOf(line)) return null;
    const m = markerOf(line);
    return m && m.ordered === first.ordered ? m : null;
  };
  let j = i + 1;
  for (; j < lines.length; j++) {
    const line = lines[j]!;
    if (isBlank(line)) {
      // A blank line ends the item; the list goes on only if the next text is a sibling marker.
      let k = j + 1;
      while (k < lines.length && isBlank(lines[k]!)) k++;
      const next = k < lines.length ? sibling(lines[k]!) : null;
      if (!next) break;
      flush();
      mk = next;
      pieces = [next.content];
      j = k;
      continue;
    }
    if (indentOf(line.text).cols < mk.contentCol) {
      if (headingOf(line) || isRule(line) || displayOf(source, line) || cardOf(line)) break;
      const m = markerOf(line);
      if (m) {
        if (m.ordered !== first.ordered) break;
        flush();
        mk = m;
        pieces = [m.content];
        continue;
      }
    }
    pieces.push(piece(line.start, line.text)); // lazy or indented continuation; deeper markers stay text
  }
  flush();
  const end = items[items.length - 1]?.span.end ?? first.markEnd;
  add({ kind: 'list', ordered: first.ordered, start: first.num, span: { start: first.at, end }, items });
  return j;
}

function paragraphBlock(source: string, lines: readonly Line[], i: number, add: (b: MdBlock) => void): number {
  const pieces = [piece(lines[i]!.start, lines[i]!.text)];
  let j = i + 1;
  for (; j < lines.length && !isBlank(lines[j]!) && !interrupts(source, lines[j]!); j++) {
    pieces.push(piece(lines[j]!.start, lines[j]!.text));
  }
  add({ kind: 'paragraph', span: spanOf(pieces), runs: parseInline(source, pieces) });
  return j;
}

/** Lines that end a paragraph without a blank line (CommonMark: only "1." may start an ordered list here). */
function interrupts(source: string, line: Line): boolean {
  if (headingOf(line) || isRule(line) || displayOf(source, line) || cardOf(line)) return true;
  const mk = markerOf(line);
  return mk !== null && mk.content.text !== '' && (!mk.ordered || mk.num === 1);
}

// ── line classifiers (block markers allow at most 3 columns of indentation) ──

function indentOf(text: string): { readonly cols: number; readonly len: number } {
  let cols = 0;
  let len = 0;
  for (; len < text.length; len++) {
    const c = text.charAt(len);
    if (c === ' ') cols++;
    else if (c === '\t') cols += 4 - (cols % 4);
    else break;
  }
  return { cols, len };
}

function piece(start: number, text: string): Piece {
  return { start: start + text.length - text.trimStart().length, text: text.trim() };
}
const pieceEnd = (p: Piece): number => p.start + p.text.length;
const spanOf = (pieces: readonly Piece[]): SourceSpan => ({ start: pieces[0]!.start, end: pieceEnd(pieces[pieces.length - 1]!) });
const isBlank = (line: Line): boolean => line.text.trim() === '';

function escapedAt(s: string, i: number): boolean {
  let k = i;
  while (k > 0 && s.charAt(k - 1) === '\\') k--;
  return (i - k) % 2 === 1;
}

function headingOf(line: Line): { readonly level: HeadingLevel; readonly span: SourceSpan; readonly content: Piece } | null {
  const ind = indentOf(line.text);
  if (ind.cols > 3) return null;
  const rest = line.text.slice(ind.len);
  const m = HEADING.exec(rest);
  if (!m) return null;
  const level = m[0].length as HeadingLevel;
  const body = piece(line.start + ind.len + level, rest.slice(level));
  const close = /(?:^|[ \t]+)#+$/.exec(body.text);
  const content = close ? { start: body.start, text: body.text.slice(0, close.index).trimEnd() } : body;
  return { level, span: { start: line.start + ind.len, end: pieceEnd(piece(line.start, line.text)) }, content };
}

/** The question piece when the line opens a self-check card (":::check Question"), else null. */
function cardOf(line: Line): Piece | null {
  const ind = indentOf(line.text);
  const rest = line.text.slice(ind.len);
  if (ind.cols > 3 || !rest.startsWith(CARD_OPEN)) return null;
  const after = rest.slice(CARD_OPEN.length);
  return after === '' || /^[ \t]/.test(after) ? piece(line.start + ind.len + CARD_OPEN.length, after) : null;
}

function isCardClose(line: Line): boolean {
  const ind = indentOf(line.text);
  return ind.cols <= 3 && CARD_CLOSE.test(line.text.slice(ind.len).trimEnd());
}

function isRule(line: Line): boolean {
  const ind = indentOf(line.text);
  return ind.cols <= 3 && RULE.test(line.text.slice(ind.len).trimEnd());
}

function markerOf(line: Line): Marker | null {
  const ind = indentOf(line.text);
  if (ind.cols > 3) return null;
  const rest = line.text.slice(ind.len);
  const m = MARKER.exec(rest);
  if (!m) return null;
  const at = line.start + ind.len;
  return {
    ordered: m[2] !== undefined, num: m[2] === undefined ? 1 : Number(m[2]),
    at, markEnd: at + m[1]!.length, contentCol: ind.cols + m[0].length,
    content: piece(at + m[0].length, rest.slice(m[0].length)),
  };
}

function displayOf(source: string, line: Line): Display | null {
  const ind = indentOf(line.text);
  if (ind.cols > 3) return null;
  const t = line.text.slice(ind.len).trimEnd();
  if (!t.startsWith('$$')) return null;
  const at = line.start + ind.len;
  const close = findDouble(t, 2);
  if (close < 0) return { kind: 'open', at };
  if (close !== t.length - 2) return null; // "$$a$$ and $$b$$" is a paragraph line with inline math
  const math = rawMath(source, at + 2, at + close, true);
  return math ? { kind: 'single', at, end: at + t.length, math } : null;
}

/** RawMath for the trimmed source text in [from, to); null when it is empty. */
function rawMath(source: string, from: number, to: number, display: boolean): RawMath | null {
  const raw = source.slice(from, to);
  const text = raw.trim();
  if (text === '') return null;
  const start = from + raw.length - raw.trimStart().length;
  return { display, source: text, span: { start, end: start + text.length } };
}

function htmlWarning(source: string, runs: readonly MdRun[]): PackWarning | null {
  for (const r of runs) {
    if (r.kind !== 'text') continue;
    const m = HTMLISH.exec(r.text);
    if (m) return warn(source, 'md-raw-html-escaped', 'info', MSG_HTML, { start: r.src + m.index, end: r.src + m.index + 2 });
  }
  return null;
}

// ── inlines ──

/** First unescaped "$$" at or after `from`, or -1. */
function findDouble(s: string, from: number): number {
  for (let k = from; k + 1 < s.length; k++) {
    if (s.charAt(k) === '\\') k++;
    else if (s.charAt(k) === '$' && s.charAt(k + 1) === '$') return k;
  }
  return -1;
}

/** Pandoc rule: a closing $ has a non-space before it and no digit after it ("$5 and $10" stays text). */
function findSingle(s: string, from: number): number {
  for (let k = from; k < s.length; k++) {
    const c = s.charAt(k);
    if (c === '\\') k++;
    else if (c === '$' && !isSpace(s.charAt(k - 1)) && !isDigit(s.charAt(k + 1))) return k;
  }
  return -1;
}

function parseInline(source: string, pieces: readonly Piece[], literal = false): MdRun[] {
  let s = '';
  const map: number[] = [];
  for (const p of pieces) {
    if (p.text === '') continue;
    if (s !== '') { s += ' '; map.push(map[map.length - 1]! + 1); }
    s += p.text;
    for (let k = 0; k < p.text.length; k++) map.push(p.start + k);
  }

  const atoms: Atom[] = [];
  const delims: Delim[] = [];
  const lit = (p: number): void => { atoms.push({ ch: s.charAt(p), at: map[p]!, math: null }); };
  // A failed closer search means no closer exists further on either, so later openers skip the scan (keeps this linear).
  let noSingle = false;
  let noDouble = false;
  let p = 0;
  while (p < s.length) {
    const c = s.charAt(p);
    if (literal) { lit(p++); continue; }
    if (c === '\\' && ESCAPABLE.test(s.charAt(p + 1))) { lit(p + 1); p += 2; continue; }
    if (c === '$' && s.charAt(p + 1) === '$') {
      const q = noDouble ? -1 : findDouble(s, p + 2);
      if (q < 0) noDouble = true;
      const math = q < 0 ? null : rawMath(source, map[p + 2] ?? 0, map[q - 1]! + 1, false);
      if (math) { atoms.push({ ch: '', at: map[p]!, math }); p = q + 2; continue; }
      lit(p); lit(p + 1); p += 2;
      continue;
    }
    if (c === '$' && !noSingle && s.charAt(p + 1) !== '' && !isSpace(s.charAt(p + 1))) {
      const q = findSingle(s, p + 1);
      if (q < 0) noSingle = true;
      const math = q < 0 ? null : rawMath(source, map[p + 1]!, map[q - 1]! + 1, false);
      if (math) { atoms.push({ ch: '', at: map[p]!, math }); p = q + 1; continue; }
    }
    if (c === '*' || c === '_') {
      let r = p;
      while (s.charAt(r) === c) r++;
      const prev = s.charAt(p - 1);
      const next = s.charAt(r);
      let open = next !== '' && !isSpace(next);
      let close = prev !== '' && !isSpace(prev);
      if (c === '_') { open = open && !isAlnum(prev); close = close && !isAlnum(next); } // intraword _ is literal
      const start = atoms.length;
      delims.push({ ch: c, start, end: start + r - p, lo: start, hi: start + r - p, open, close });
      while (p < r) lit(p++);
      continue;
    }
    lit(p++);
  }

  // Simplified CommonMark delimiter matching; per-char "bottom" indexes keep failed searches linear.
  const strong = new Array<number>(atoms.length + 1).fill(0);
  const em = new Array<number>(atoms.length + 1).fill(0);
  const stack: Delim[] = [];
  const bottom: Record<string, number> = { '*': 0, _: 0 };
  for (const d of delims) {
    while (d.close && d.hi > d.lo) {
      const floor = bottom[d.ch] ?? 0;
      let t = stack.length - 1;
      while (t >= floor && stack[t]!.ch !== d.ch) t--;
      if (t < floor) { bottom[d.ch] = stack.length; break; }
      const o = stack[t]!;
      const use = o.hi - o.lo >= 2 && d.hi - d.lo >= 2 ? 2 : 1;
      o.hi -= use;
      const marks = use === 2 ? strong : em;
      marks[o.hi] = marks[o.hi]! + 1; // style the atoms between the consumed delimiters (difference array)
      marks[d.lo + use] = marks[d.lo + use]! - 1;
      d.lo += use;
      stack.length = o.hi > o.lo ? t + 1 : t;
      for (const k of ['*', '_']) bottom[k] = Math.min(bottom[k] ?? 0, stack.length);
    }
    if (d.open && d.hi > d.lo) stack.push(d);
  }
  const drop = new Array<boolean>(atoms.length).fill(false);
  for (const d of delims) {
    for (let k = d.start; k < d.lo; k++) drop[k] = true;
    for (let k = d.hi; k < d.end; k++) drop[k] = true;
  }

  const runs: MdRun[] = [];
  let text = '';
  let src = 0;
  let next = 0;
  let curStrong = false;
  let curEm = false;
  let depthStrong = 0;
  let depthEm = 0;
  const flush = (): void => {
    if (text !== '') runs.push({ kind: 'text', text, strong: curStrong, em: curEm, src });
    text = '';
  };
  for (let k = 0; k < atoms.length; k++) {
    depthStrong += strong[k]!;
    depthEm += em[k]!;
    if (drop[k]) continue;
    const a = atoms[k]!;
    const st = depthStrong > 0;
    const e = depthEm > 0;
    if (a.math) {
      flush();
      runs.push({ kind: 'math', math: a.math, strong: st, em: e, src: a.at });
      continue;
    }
    if (text !== '' && (st !== curStrong || e !== curEm || a.at !== next)) flush();
    if (text === '') { src = a.at; curStrong = st; curEm = e; }
    text += a.ch;
    next = a.at + 1;
  }
  flush();
  return runs;
}
