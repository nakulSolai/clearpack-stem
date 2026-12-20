/**
 * Before-and-after for one equation (Studio only; never shipped in a pack).
 *
 * "Before" is an ILLUSTRATIVE flat reading: the symbols read left to right with every structural boundary dropped
 * (where a fraction, root or exponent starts and ends), the way a linear text reading loses them. It is generated
 * here to show the problem; it is not a transcript of any particular screen reader.
 * "After" is the exact reading ClearPack ships (MathExpression.speech), plus how many parts the keyboard tree has.
 */
import type { MathExpression, MathNode } from '../core/types.ts';

const SIGN: Readonly<Record<string, string>> = { '-': 'minus', '+': 'plus', '±': 'plus or minus', '∓': 'minus or plus' };
const BIGOP: Readonly<Record<string, string>> = { sum: 'sum', prod: 'product', int: 'integral', lim: 'limit' };
const FN: Readonly<Record<string, string>> = { sin: 'sine', cos: 'cosine', tan: 'tangent', sec: 'secant', csc: 'cosecant', cot: 'cotangent', ln: 'natural log', log: 'log', exp: 'exp' };
const DELIM: Readonly<Record<string, readonly [string, string]>> = { paren: ['open paren', 'close paren'], bracket: ['open bracket', 'close bracket'], brace: ['open brace', 'close brace'] };

function flat(n: MathNode): string {
  switch (n.kind) {
    case 'number': return n.value;
    case 'ident': case 'symbol': case 'op': return n.spoken;
    case 'text': return n.text;
    case 'row': return n.children.map(flat).join(' ');
    case 'sign': return `${SIGN[n.sign] ?? n.sign} ${flat(n.operand)}`;
    case 'group': {
      const [open, close] = DELIM[n.delim] ?? ['', ''];
      return `${open} ${flat(n.content)} ${close}`;
    }
    // No "fraction", "numerator" or "end fraction": only the word between the two parts.
    case 'frac': return `${flat(n.num)} over ${flat(n.den)}`;
    // No "end root": the listener cannot tell where the radicand stops.
    case 'sqrt': return n.index ? `root ${flat(n.index)} ${flat(n.radicand)}` : `square root ${flat(n.radicand)}`;
    case 'script': {
      const sub = n.sub ? ` sub ${flat(n.sub)}` : '';
      const p = n.sup ? flat(n.sup) : '';
      const sup = !n.sup ? '' : p === '2' ? ' squared' : p === '3' ? ' cubed' : ` to the ${p}`;
      return `${flat(n.base)}${sub}${sup}`;
    }
    case 'bigop': {
      const parts = [BIGOP[n.op] ?? n.op, n.lower ? flat(n.lower) : '', n.upper ? flat(n.upper) : '', n.body ? flat(n.body) : ''];
      if (n.differential) parts.push(`d ${flat(n.differential)}`);
      return parts.join(' ');
    }
    case 'fn': return [FN[n.name] ?? n.name, n.sub ? flat(n.sub) : '', n.sup ? flat(n.sup) : '', flat(n.arg)].join(' ');
    case 'accent': return `${n.accent} ${flat(n.base)}`;
    case 'fallback': return n.raw;
  }
}

/** The illustrative flat reading of a whole equation: one line, single spaces. */
export function flatReading(root: MathNode): string {
  try {
    return flat(root).replace(/\s+/g, ' ').trim();
  } catch {
    return '';
  }
}

export interface Comparison {
  readonly label: string;          // "Equation 2"
  readonly source: string;         // the typed LaTeX
  readonly before: string;         // illustrative flat reading
  readonly after: string;          // ClearPack's reading, exactly as the pack speaks it
  readonly parts: number;          // parts you can step through with the arrow keys
  readonly explorable: boolean;    // false for a whole-expression fallback (no tree)
}

/** One comparison per display equation, in document order. */
export function comparisons(math: readonly MathExpression[]): Comparison[] {
  return math.filter((m) => m.display).map((m, i) => ({
    label: `Equation ${i + 1}`, source: m.source, before: flatReading(m.root), after: m.speech,
    parts: m.nodeCount, explorable: m.root.kind !== 'fallback',
  }));
}
