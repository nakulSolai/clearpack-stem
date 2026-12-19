/**
 * Spoken forms for MathTree (docs/PLAN.md §5). Rule: leaf parts get brief forms; compound parts get an
 * opener and an explicit end marker, so a listener always knows where a fraction, root or power stops.
 * Names never contain positions ("2 of 3"): the screen reader reads aria-posinset/setsize itself.
 */
import type { FallbackNode, GroupDelim, MathNode, MathRole, PartLabel, RowNode } from './types.ts';
import { ACCENTS, BIGOP_SPEECH, FN_SPEECH, SIGN_SPEECH } from './mathCommands.ts';

const isLeaf = (n: MathNode): boolean => n.kind === 'number' || n.kind === 'ident' || n.kind === 'symbol' || n.kind === 'text';
/** Parts that need their own end marker when they sit inside a power base or a function input. */
const isLoose = (n: MathNode): boolean => n.kind === 'row' || n.kind === 'sign';
const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
const GROUP_WORD: Readonly<Record<GroupDelim, string>> = { paren: 'paren', bracket: 'bracket', brace: 'brace' };

/** Superscript symbols read straight after the base: 0^+ is "0 plus", f^\prime is "f prime". */
const PLAIN_SUP: ReadonlySet<string> = new Set(['+', '\u2212', '±', '∓', '′', "'"]);

function powerSpeech(sup: MathNode): string {
  if (sup.kind === 'number' && sup.value === '2') return ' squared';
  if (sup.kind === 'number' && sup.value === '3') return ' cubed';
  if (sup.kind === 'symbol' && (sup.text === '∘' || sup.text === '°')) return ' degrees';
  if (sup.kind === 'symbol' && PLAIN_SUP.has(sup.text)) return ` ${sup.spoken}`;
  return isLeaf(sup) ? ` to the ${say(sup)}` : ` to the power of, ${say(sup)}, end power`;
}

function rootHead(index: MathNode | null): string {
  if (!index) return 'square root of';
  if (index.kind === 'number' && index.value === '3') return 'cube root of';
  return isLeaf(index) ? `root with index ${say(index)} of` : `root with index, ${say(index)}, end index, of`;
}

function fallbackLabel(n: FallbackNode): string {
  return n.reason === 'unknown-command' || n.reason === 'unsupported-environment' ? 'unsupported math' : 'unreadable math';
}

function say(n: MathNode): string {
  switch (n.kind) {
    case 'number': return n.value;
    case 'ident': case 'symbol': case 'op': return n.spoken;
    case 'text': return clean(n.text) || 'blank text';
    case 'row': return n.children.map(say).join(' ');
    case 'sign': return `${SIGN_SPEECH[n.sign]} ${say(n.operand)}`;
    case 'group': {
      const w = GROUP_WORD[n.delim];
      return `open ${w} ${say(n.content)} close ${w}`;
    }
    case 'frac': return isLeaf(n.num) && isLeaf(n.den)
      ? `fraction ${say(n.num)} over ${say(n.den)}, end fraction`
      : `fraction, numerator: ${say(n.num)}; denominator: ${say(n.den)}; end fraction`;
    case 'sqrt': return `${rootHead(n.index)} ${say(n.radicand)}, end root`;
    case 'script': {
      let s = isLoose(n.base) ? `base, ${say(n.base)}, end base,` : say(n.base);
      if (n.sub) s += isLeaf(n.sub) ? ` sub ${say(n.sub)}` : ` subscript, ${say(n.sub)}, end subscript`;
      if (n.sup) s += powerSpeech(n.sup);
      return s;
    }
    case 'fn': {
      const name = FN_SPEECH[n.name];
      const base = !n.sub ? '' : isLeaf(n.sub) ? ` base ${say(n.sub)}` : ` base, ${say(n.sub)}, end base,`;
      const head = `${name}${base}${n.sup ? powerSpeech(n.sup) : ''} of`;
      return isLoose(n.arg) ? `${head}, ${say(n.arg)}, end ${name}` : `${head} ${say(n.arg)}`;
    }
    case 'bigop': {
      const name = BIGOP_SPEECH[n.op];
      let s = name;
      if (n.op === 'lim') {
        if (n.lower) s += ` as ${say(n.lower)}`;
        if (n.upper) s += ` with superscript ${say(n.upper)}`;
      } else {
        if (n.lower) s += ` from ${say(n.lower)}`;
        if (n.upper) s += ` to ${say(n.upper)}`;
      }
      if (n.body) s += ` of ${say(n.body)}`;
      if (n.differential) s += ` d ${n.differential.spoken}`;
      return s === name ? name : `${s}, end ${name}`;
    }
    case 'accent': {
      const a = ACCENTS[n.accent];
      if (!isLeaf(n.base)) return `${a.word} over, ${say(n.base)}, end ${a.word}`;
      return a.before ? `${a.word} ${say(n.base)}` : `${say(n.base)} ${a.word}`;
    }
    case 'fallback': {
      const raw = clean(n.raw);
      if (raw === '') return 'empty math';
      const label = fallbackLabel(n);
      return n.role === 'root' ? `${label}, shown as typed: ${raw}` : `${label}, shown as typed: ${raw}, end ${label}`;
    }
  }
}

/** MathSpeak-like reading of a node and everything under it. Never throws. */
export function speak(node: MathNode): string {
  try {
    return say(node);
  } catch {
    return 'math';
  }
}

const INEQUALITY: ReadonlySet<string> = new Set(['<', '>', '≤', '≥', '≠', '≪', '≫']);

function relationLabel(row: RowNode): string {
  const ops = row.children.flatMap((c) => (c.kind === 'op' ? [c.text] : []));
  if (ops.every((t) => t === '=')) return 'equation';
  return ops.every((t) => INEQUALITY.has(t)) ? 'inequality' : 'relation';
}

/** Short kind word for the "Path:" readout: 'fraction', 'square root', 'sum of 3 terms', 'x'. */
export function kindLabel(node: MathNode): string {
  try {
    switch (node.kind) {
      case 'row': {
        const operands = node.children.filter((c) => c.kind !== 'op').length;
        if (node.rowKind === 'sum') return `sum of ${operands} terms`;
        if (node.rowKind === 'product') return `product of ${operands} factors`;
        return relationLabel(node);
      }
      case 'frac': return 'fraction';
      case 'sqrt': return !node.index ? 'square root' : node.index.kind === 'number' && node.index.value === '3' ? 'cube root' : 'root';
      case 'script': return node.sub && node.sup ? 'subscript and power' : node.sup ? 'power' : 'subscript';
      case 'bigop': return BIGOP_SPEECH[node.op];
      case 'sign': return SIGN_SPEECH[node.sign];
      case 'group': return node.delim === 'paren' ? 'parentheses' : node.delim === 'bracket' ? 'brackets' : 'braces';
      case 'fn': return FN_SPEECH[node.name];
      case 'accent': return ACCENTS[node.accent].word;
      case 'fallback': return fallbackLabel(node);
      default: return say(node);
    }
  } catch {
    return 'math';
  }
}

const PART: Readonly<Record<MathRole, PartLabel>> = {
  root: '', numerator: 'numerator', denominator: 'denominator', radicand: 'inside the square root',
  index: 'root index', base: 'base', subscript: 'subscript', superscript: 'exponent',
  lowerLimit: 'lower limit', upperLimit: 'upper limit', body: 'body', differential: 'variable of integration',
  argument: 'function input', content: 'inside the brackets',
  logBase: 'log base', accented: 'under the accent',
  operand: '', term: '', factor: '', side: '', operator: '',
};

/** Plain-language name of the part `node` plays in `parent`; '' for the root and for row items. */
export function partLabel(node: MathNode, parent: MathNode | null): PartLabel {
  if (parent === null) return '';
  if (node.role === 'radicand' && parent.kind === 'sqrt' && parent.index) return 'inside the root';
  return PART[node.role] ?? '';
}

/** Accessible name of a treeitem: "numerator: negative b plus ...". */
export function treeItemName(node: MathNode, parent: MathNode | null): string {
  const part = partLabel(node, parent);
  const spoken = speak(node);
  return part ? `${part}: ${spoken}` : spoken;
}

/** Short word for the Path readout (data-cp-p): the part name when there is one, else the kind word. */
export function partWord(node: MathNode, parent: MathNode | null): string {
  return partLabel(node, parent) || kindLabel(node);
}
