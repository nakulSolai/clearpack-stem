/**
 * Sentence splitter for analysis text (Sentence.plain: markup removed, each math = U+FFFC). Total.
 * English heuristics: a sentence ends after . ! ? or … (plus closing quotes/brackets) when whitespace
 * and then an uppercase letter, digit, opening quote, U+FFFC or the end of the text follow.
 * A newline always ends a sentence (plain normally has none).
 */
import type { SourceSpan } from './types.ts';

/** Never end a sentence: titles, Latin and weekday abbreviations ("Dr. Smith", "e.g. Newton", "Fri. Dec. 20"). */
const NEVER_END = ['dr.', 'mr.', 'mrs.', 'ms.', 'prof.', 'e.g.', 'i.e.', 'cf.', 'vs.', 'approx.', 'ca.', 'resp.', 'al.', 'incl.', 'esp.', 'viz.',
  'mon.', 'tue.', 'tues.', 'wed.', 'thu.', 'thur.', 'thurs.', 'fri.'];
/** Usually precede a number ("Fig. 2", "No. 3", "p. 45", "Dec. 20"): no break before a digit. */
const NUMBER_PREFIX = ['no.', 'nos.', 'p.', 'pp.', 'fig.', 'figs.', 'eq.', 'eqs.', 'ex.', 'ch.', 'sec.', 'vol.', 'ref.',
  'jan.', 'feb.', 'mar.', 'apr.', 'jun.', 'jul.', 'aug.', 'sep.', 'sept.', 'oct.', 'nov.', 'dec.'];
/** Can end a sentence ("... by 5 p.m. Late work ..."); a lowercase word after them never starts one. */
const MAY_END = ['a.m.', 'p.m.', 'etc.'];

/** Lowercase abbreviations, with their final dot, that the splitter knows about. */
export const ABBREVIATIONS: ReadonlySet<string> = new Set([...NEVER_END, ...NUMBER_PREFIX, ...MAY_END]);
const NEVER = new Set(NEVER_END);
const NUMBERED = new Set(NUMBER_PREFIX);

const TERMINAL = /[.!?\u2026]/;
const CLOSER = /["')\]}\u201D\u2019\u00BB]/;
/** Characters that can open a sentence; "(" and "[" cover enumerators like "(b)", bullets cover pasted inline lists. */
const STARTER = /[\p{Lu}\p{Lt}\p{Nd}"'\u201C\u2018\u00AB\uFFFC(\[\u2022\u25E6\u25AA\u25CF\u25BA]/u;
const isSpace = (c: string): boolean => c !== '' && /\s/.test(c);

/** Trimmed sentence spans, in order, covering every non-space character of `plain`. */
export function splitSentences(plain: string): readonly SourceSpan[] {
  const text = typeof plain === 'string' ? plain : '';
  const spans: SourceSpan[] = [];
  const push = (from: number, to: number): void => {
    while (from < to && isSpace(text.charAt(from))) from++;
    while (to > from && isSpace(text.charAt(to - 1))) to--;
    if (from < to) spans.push({ start: from, end: to });
  };
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (c === '\n') { push(start, i); start = i + 1; continue; }
    if (!TERMINAL.test(c)) continue;
    let end = i + 1;
    while (end < text.length && TERMINAL.test(text.charAt(end))) end++;
    const termEnd = end;
    while (end < text.length && CLOSER.test(text.charAt(end))) end++;
    if (breaksAfter(text, i, termEnd, end)) { push(start, end); start = end; }
    i = end - 1;
  }
  push(start, text.length);
  return spans;
}

/** Terminal punctuation at [i, termEnd), closers up to `end`: does a sentence end at `end`? */
function breaksAfter(text: string, i: number, termEnd: number, end: number): boolean {
  if (end < text.length && !isSpace(text.charAt(end))) return false; // "3.14", "e.g," , "x.y"
  let k = end;
  while (k < text.length && isSpace(text.charAt(k)) && text.charAt(k) !== '\n') k++;
  if (k >= text.length || text.charAt(k) === '\n') return true;
  const next = text.charAt(k);
  if (!STARTER.test(next)) return false;
  if (termEnd - i > 1 || text.charAt(i) !== '.') return true;
  const word = wordBefore(text, i);
  if (NEVER.has(word)) return false;
  // "Fig. 2" and "Eq. (3)": a numbered abbreviation never ends before a number, bracketed or not.
  const numberAt = next === '(' || next === '[' ? text.charAt(k + 1) : next;
  return !(NUMBERED.has(word) && /\p{Nd}/u.test(numberAt));
}

/** The lowercased word ending at the period text[i], without leading brackets or quotes ("(e.g." -> "e.g."). */
function wordBefore(text: string, i: number): string {
  let k = i;
  while (k > 0 && !isSpace(text.charAt(k - 1))) k--;
  return text.slice(k, i + 1).replace(/^[("'\[\u201C\u2018\u00AB]+/, '').toLowerCase();
}
