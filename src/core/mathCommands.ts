/**
 * Lookup tables for the MathTree parser (mathTree.ts) and its speech (mathSpeech.ts). Pure data.
 * Every lookup keyed by user text goes through a Map, so input such as "constructor" never reaches
 * Object.prototype.
 */
import type { BigOpName, FnName, MathTokenKind, OpClass, SignSymbol } from './types.ts';

export interface OpInfo { readonly op: OpClass; readonly text: string; readonly spoken: string }

/** How the parser treats a backslash command. `text` is the display glyph (also the Unicode alias). */
export type CommandInfo =
  | { readonly role: 'frac' }
  | { readonly role: 'sqrt'; readonly text: string }
  | { readonly role: 'bigop'; readonly op: BigOpName; readonly text: string }
  | { readonly role: 'fn'; readonly name: FnName; readonly text: string; readonly spoken: string }
  | { readonly role: 'ident'; readonly text: string; readonly spoken: string }
  | { readonly role: 'symbol'; readonly text: string; readonly spoken: string }
  | { readonly role: 'op'; readonly op: OpClass; readonly text: string; readonly spoken: string }
  | AccentInfo                   // \vec{F}, \bar{x}: an accented identifier
  | { readonly role: 'text' }    // \text{...}: inner content kept verbatim
  | { readonly role: 'env' }     // \begin{name}...\end{name}: one opaque token
  | { readonly role: 'space' };  // spacing, sizing and font commands: dropped, so \mathbf{F} reads as {F}

/**
 * An accent over one identifier. The parser folds it into the IdentNode: `mark` (a combining character)
 * is appended to the identifier's text, and mathml.ts draws it back as <mover> with `over` on top.
 * No `text` field, so accents never become Unicode aliases.
 */
export interface AccentInfo {
  readonly role: 'accent'; readonly mark: string; readonly over: string; readonly word: string; readonly before: boolean;
}

export const FN_SPEECH: Readonly<Record<FnName, string>> = {
  sin: 'sine', cos: 'cosine', tan: 'tangent', sec: 'secant', csc: 'cosecant', cot: 'cotangent',
  ln: 'natural log', log: 'log', exp: 'exponential',
};
export const BIGOP_SPEECH: Readonly<Record<BigOpName, string>> = { sum: 'sum', prod: 'product', int: 'integral', lim: 'limit' };
export const BIGOP_TEXT: Readonly<Record<BigOpName, string>> = { sum: '∑', prod: '∏', int: '∫', lim: 'lim' };
/** A lone sign in a script (0^+, x^-): read as the operator word, so \lim_{h\to 0^+} says "0 plus". */
export const SIGN_WORD: Readonly<Record<SignSymbol, string>> = { '-': 'minus', '+': 'plus', '±': 'plus or minus', '∓': 'minus or plus' };
export const SIGN_SPEECH: Readonly<Record<SignSymbol, string>> = { '-': 'negative', '+': 'positive', '±': 'plus or minus', '∓': 'minus or plus' };

/** Spoken form of a one-letter identifier: "x", "capital L". */
export function letterSpoken(letter: string): string {
  return /^[A-Z]$/.test(letter) ? `capital ${letter}` : letter;
}

// [command, glyph, spoken (defaults to the command name)]
const GREEK: ReadonlyArray<readonly [string, string, string?]> = [
  ['alpha', 'α'], ['beta', 'β'], ['gamma', 'γ'], ['delta', 'δ'], ['epsilon', 'ϵ'], ['varepsilon', 'ε', 'epsilon'],
  ['zeta', 'ζ'], ['eta', 'η'], ['theta', 'θ'], ['vartheta', 'ϑ', 'theta'], ['iota', 'ι'], ['kappa', 'κ'],
  ['lambda', 'λ'], ['mu', 'μ'], ['nu', 'ν'], ['xi', 'ξ'], ['pi', 'π'], ['varpi', 'ϖ', 'pi'], ['rho', 'ρ'],
  ['varrho', 'ϱ', 'rho'], ['sigma', 'σ'], ['varsigma', 'ς', 'sigma'], ['tau', 'τ'], ['upsilon', 'υ'],
  ['phi', 'ϕ'], ['varphi', 'φ', 'phi'], ['chi', 'χ'], ['psi', 'ψ'], ['omega', 'ω'],
  ['Gamma', 'Γ', 'capital gamma'], ['Delta', 'Δ', 'capital delta'], ['Theta', 'Θ', 'capital theta'],
  ['Lambda', 'Λ', 'capital lambda'], ['Xi', 'Ξ', 'capital xi'], ['Pi', 'Π', 'capital pi'],
  ['Sigma', 'Σ', 'capital sigma'], ['Upsilon', 'Υ', 'capital upsilon'], ['Phi', 'Φ', 'capital phi'],
  ['Psi', 'Ψ', 'capital psi'], ['Omega', 'Ω', 'capital omega'],
  ['hbar', 'ℏ', 'h bar'], ['ell', 'ℓ', 'ell'], ['max', 'max'], ['min', 'min'],
];

const entries: Array<[string, CommandInfo]> = [];
const add = (names: string, info: CommandInfo): void => {
  for (const name of names.split(' ')) entries.push([`\\${name}`, info]);
};
const op = (names: string, opClass: OpClass, text: string, spoken: string): void => add(names, { role: 'op', op: opClass, text, spoken });
const sym = (names: string, text: string, spoken: string): void => add(names, { role: 'symbol', text, spoken });

add('frac dfrac tfrac cfrac', { role: 'frac' });
add('sqrt', { role: 'sqrt', text: '√' });
add('sum', { role: 'bigop', op: 'sum', text: '∑' });
add('prod', { role: 'bigop', op: 'prod', text: '∏' });
add('int', { role: 'bigop', op: 'int', text: '∫' });
add('lim', { role: 'bigop', op: 'lim', text: 'lim' });
for (const name of Object.keys(FN_SPEECH) as FnName[]) add(name, { role: 'fn', name, text: name, spoken: FN_SPEECH[name] });
for (const [name, text, spoken] of GREEK) add(name, { role: 'ident', text, spoken: spoken ?? name });
op('cdot', 'mul', '·', 'times');
op('times', 'mul', '×', 'times');
op('div', 'mul', '÷', 'divided by');
op('pm', 'add', '±', 'plus or minus');
op('mp', 'add', '∓', 'minus or plus');
op('le leq', 'rel', '≤', 'is less than or equal to');
op('ge geq', 'rel', '≥', 'is greater than or equal to');
op('ne neq', 'rel', '≠', 'is not equal to');
op('lt', 'rel', '<', 'is less than');
op('gt', 'rel', '>', 'is greater than');
op('ll', 'rel', '≪', 'is much less than');
op('gg', 'rel', '≫', 'is much greater than');
op('approx', 'rel', '≈', 'is approximately equal to');
op('equiv', 'rel', '≡', 'is equivalent to');
op('propto', 'rel', '∝', 'is proportional to');
op('to rightarrow', 'rel', '→', 'approaches');
op('Rightarrow implies', 'rel', '⇒', 'implies');
sym('infty', '∞', 'infinity');
sym('partial', '∂', 'partial');
sym('nabla', '∇', 'del');
sym('prime', '′', 'prime');
sym('ldots dots', '…', 'dot dot dot');
sym('cdots', '⋯', 'dot dot dot');
sym('degree', '°', 'degrees');
sym('circ', '∘', 'circle');
sym('angle', '∠', 'angle');
sym('%', '%', 'percent');
sym('$', '$', 'dollar');
sym('#', '#', 'number sign');
sym('&', '&', 'and');
sym('_', '_', 'underscore');
const accent = (names: string, mark: string, over: string, word: string, before = false): void =>
  add(names, { role: 'accent', mark, over, word, before });
accent('vec', '\u20D7', '\u2192', 'vector', true);
accent('bar overline', '\u0305', '\u00AF', 'bar');
accent('hat widehat', '\u0302', '^', 'hat');
accent('tilde widetilde', '\u0303', '~', 'tilde');
accent('dot', '\u0307', '\u02D9', 'dot');
accent('ddot', '\u0308', '\u00A8', 'double dot');
add('text textrm textit textbf mathrm operatorname mbox', { role: 'text' });
add('begin', { role: 'env' });
add(', ; : ! quad qquad left right displaystyle textstyle big Big bigg Bigg bigl bigr Bigl Bigr mathbf mathit mathsf mathbb mathcal boldsymbol', { role: 'space' });
entries.push(['\\ ', { role: 'space' }]);

export const COMMANDS: ReadonlyMap<string, CommandInfo> = new Map(entries);

export const ASCII_OPS: ReadonlyMap<string, OpInfo> = new Map<string, OpInfo>([
  ['+', { op: 'add', text: '+', spoken: 'plus' }],
  ['-', { op: 'add', text: '−', spoken: 'minus' }],
  ['*', { op: 'mul', text: '×', spoken: 'times' }],
  ['/', { op: 'mul', text: '/', spoken: 'divided by' }],
  ['=', { op: 'rel', text: '=', spoken: 'equals' }],
  ['<', { op: 'rel', text: '<', spoken: 'is less than' }],
  ['>', { op: 'rel', text: '>', spoken: 'is greater than' }],
]);

export const SYMBOL_SPEECH: ReadonlyMap<string, string> = new Map([
  [',', 'comma'], ["'", 'prime'], ['!', 'factorial'], ['|', 'vertical bar'], [':', 'colon'], [';', 'semicolon'],
  ['.', 'dot'], ['?', 'question mark'], ['%', 'percent'], ['°', 'degrees'], ['²', 'squared'], ['³', 'cubed'],
  ['″', 'double prime'], ['#', 'number sign'], ['$', 'dollar'], ['&', 'and'],
]);

/** Combining mark of an accented identifier -> the glyph MathML draws over its base. */
export const ACCENT_OVER: ReadonlyMap<string, string> = new Map(
  entries.flatMap(([, info]) => (info.role === 'accent' ? [[info.mark, info.over] as const] : [])),
);

export interface AliasToken { readonly kind: MathTokenKind; readonly text: string }

/** Typed Unicode math characters (≤ × · ± π ∞ ...) -> the token of the equivalent LaTeX. First command wins. */
export const UNICODE_ALIASES: ReadonlyMap<string, AliasToken> = (() => {
  const aliases = new Map<string, AliasToken>([['−', { kind: 'op', text: '-' }]]);
  for (const [name, info] of COMMANDS) {
    // ASCII glyphs (\lt's "<", \_'s "_") must keep their own meaning, so only non-ASCII glyphs alias.
    if ('text' in info && info.text.length === 1 && info.text.charCodeAt(0) > 0x7f && !aliases.has(info.text)) {
      aliases.set(info.text, { kind: 'command', text: name });
    }
  }
  return aliases;
})();
