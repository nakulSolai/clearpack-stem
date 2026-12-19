/**
 * MathTree -> presentation MathML (visual only; the math element is aria-hidden and the speech text
 * or tree outline carries the meaning). Each node's outermost element carries data-cp-n="<node id>",
 * so the runtime can highlight what the focused treeitem draws. Every text goes through escapeHtml.
 */
import type { BigOpNode, MathExpression, MathNode } from './types.ts';
import { ACCENT_OVER, BIGOP_TEXT } from './mathCommands.ts';
import { escapeHtml } from './text.ts';

const SIGN_GLYPH: Readonly<Record<string, string>> = { '-': '\u2212', '+': '+', '±': '±', '∓': '∓' };
const DELIMS: Readonly<Record<string, readonly [string, string]>> = { paren: ['(', ')'], bracket: ['[', ']'], brace: ['{', '}'] };

const el = (tag: string, n: MathNode, inner: string): string => `<${tag} data-cp-n="${escapeHtml(n.id)}">${inner}</${tag}>`;
const mo = (text: string): string => `<mo>${escapeHtml(text)}</mo>`;
const SIGN_SYMBOLS: ReadonlySet<string> = new Set(['+', '\u2212', '±', '∓']);

/** An identifier whose text ends in an accent mark (from \vec, \bar ...) is drawn as <mover>. */
function ident(n: MathNode, text: string): string {
  const over = text.length > 1 ? ACCENT_OVER.get(text.slice(-1)) : undefined;
  if (over === undefined) return el('mi', n, escapeHtml(text));
  return `<mover accent="true" data-cp-n="${escapeHtml(n.id)}"><mi>${escapeHtml(text.slice(0, -1))}</mi>${mo(over)}</mover>`;
}

/** MathML collapses edge spaces in mtext; keep the author's spacing visible. */
const mtext = (text: string): string => escapeHtml(text).replace(/^ +| +$/g, (m) => '\u00a0'.repeat(m.length));

function bigop(n: BigOpNode): string {
  const glyph = n.op === 'lim' ? '<mi>lim</mi>' : mo(BIGOP_TEXT[n.op]);
  const lower = n.lower ? node(n.lower) : '';
  const upper = n.upper ? node(n.upper) : '';
  const int = n.op === 'int';
  let head = glyph;
  if (n.lower && n.upper) head = int ? `<msubsup>${glyph}${lower}${upper}</msubsup>` : `<munderover>${glyph}${lower}${upper}</munderover>`;
  else if (n.lower) head = int ? `<msub>${glyph}${lower}</msub>` : `<munder>${glyph}${lower}</munder>`;
  else if (n.upper) head = int ? `<msup>${glyph}${upper}</msup>` : `<mover>${glyph}${upper}</mover>`;
  const body = n.body ? node(n.body) : '';
  const diff = n.differential
    ? `<mspace width="0.1667em"></mspace><mi mathvariant="normal">d</mi>${node(n.differential)}` : '';
  return el('mrow', n, head + body + diff);
}

function node(n: MathNode): string {
  switch (n.kind) {
    case 'number': return el('mn', n, escapeHtml(n.value));
    case 'ident': return ident(n, n.text);
    case 'symbol': return SIGN_SYMBOLS.has(n.text) ? el('mo', n, escapeHtml(n.text)) : el('mi', n, escapeHtml(n.text));
    case 'text': return el('mtext', n, mtext(n.text));
    case 'op': return el('mo', n, escapeHtml(n.text));
    case 'row': return el('mrow', n, n.children.map(node).join(''));
    case 'sign': return el('mrow', n, `<mo form="prefix">${escapeHtml(SIGN_GLYPH[n.sign] ?? n.sign)}</mo>${node(n.operand)}`);
    case 'group': {
      const [open, close] = DELIMS[n.delim] ?? ['(', ')'];
      return el('mrow', n, mo(open) + node(n.content) + mo(close));
    }
    case 'frac': return el('mfrac', n, node(n.num) + node(n.den));
    case 'sqrt': return n.index ? el('mroot', n, node(n.radicand) + node(n.index)) : el('msqrt', n, node(n.radicand));
    case 'script': {
      const base = node(n.base);
      if (n.sub && n.sup) return el('msubsup', n, base + node(n.sub) + node(n.sup));
      if (n.sup) return el('msup', n, base + node(n.sup));
      return el('msub', n, base + (n.sub ? node(n.sub) : '<mrow></mrow>'));
    }
    case 'bigop': return bigop(n);
    case 'fn': {
      const name = `<mi>${escapeHtml(n.name)}</mi>`;
      const head = n.sup ? `<msup>${name}${node(n.sup)}</msup>` : name;
      return el('mrow', n, `${head}<mo>\u2061</mo>${node(n.arg)}`);
    }
    case 'fallback': return el('merror', n, `<mtext>${mtext(n.raw)}</mtext>`);
  }
}

/** <math display="block|inline" aria-hidden="true">…</math> for one expression. */
export function renderMathML(expr: MathExpression): string {
  return `<math display="${expr.display ? 'block' : 'inline'}" aria-hidden="true">${node(expr.root)}</math>`;
}
