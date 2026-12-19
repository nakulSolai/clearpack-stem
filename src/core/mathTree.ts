/**
 * MathTree parser: a LaTeX subset -> MathNode tree with path ids (docs/PLAN.md §5 and §6 "Math grammar").
 * Grammar (recursive descent): relation > additive > leading sign > product (explicit and implicit) > ^ _ > atom.
 * parseMath is total. Unknown commands and \begin...\end blocks become LOCAL FallbackNodes, so the rest of
 * the tree stays navigable; structural errors turn the WHOLE expression into one FallbackNode.
 */
import type {
  FallbackNode, FallbackReason, IdentNode, MathId, MathIssue, MathNode, MathNodeId, MathParseResult,
  MathRole, MathToken, MathTokenKind, OpClass, RowKind, RowNode, SignSymbol, SourceSpan,
} from './types.ts';
import { ASCII_OPS, COMMANDS, SIGN_WORD, SYMBOL_SPEECH, UNICODE_ALIASES, letterSpoken } from './mathCommands.ts';
import type { CommandInfo, OpInfo } from './mathCommands.ts';

export const MATH_LIMITS = { maxChars: 4000, maxDepth: 40 } as const;

// ───────── tokenizer ─────────

const SPACE = /\s/;
const DIGIT = /[0-9]/;
const LETTER = /[A-Za-z]/;
const NUMBER_RE = /[0-9]*\.?[0-9]+/y;
const COMMAND_RE = /\\(?:[A-Za-z]+|.)?/suy;
const ENV_NAME_RE = /\s*\{([A-Za-z*]+)\}/y;
const SINGLE: ReadonlyMap<string, MathTokenKind> = new Map<string, MathTokenKind>([
  ['+', 'op'], ['-', 'op'], ['*', 'op'], ['/', 'op'], ['=', 'rel'], ['<', 'rel'], ['>', 'rel'],
  ['(', 'open'], ['[', 'open'], ['{', 'open'], [')', 'close'], [']', 'close'], ['}', 'close'],
  ['^', 'sup'], ['_', 'sub'],
]);

/** Index just past the "}" that matches the "{" at `open`, or -1. Backslash escapes are skipped. */
function braceEnd(src: string, open: number): number {
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    const ch = src.charAt(j);
    if (ch === '\\') j++;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return j + 1;
  }
  return -1;
}

/**
 * Total: every character lands in a token or is skipped as space; the list always ends with 'eof'.
 * Spacing, sizing and font commands are dropped here. A Unicode alias (≤ × π ...) becomes the token of its
 * LaTeX command, so its text is the command name while its span covers the typed character.
 */
export function tokenizeMath(source: string): readonly MathToken[] {
  const out: MathToken[] = [];
  const push = (kind: MathTokenKind, text: string, start: number, end: number): void => {
    out.push({ kind, text, span: { start, end } });
  };
  const readCommand = (start: number): number => {
    COMMAND_RE.lastIndex = start;
    const name = COMMAND_RE.exec(source)?.[0] ?? '\\';
    let end = start + name.length;
    const info = COMMANDS.get(name);
    if (name === '\\{' || name === '\\}') {
      push(name === '\\{' ? 'open' : 'close', name, start, end);
    } else if (info?.role === 'space') {
      if ((name === '\\left' || name === '\\right') && source.charAt(end) === '.') end++; // invisible delimiter
    } else if (info?.role === 'text') {
      let j = end;
      while (SPACE.test(source.charAt(j))) j++;
      const close = source.charAt(j) === '{' ? braceEnd(source, j) : -1;
      if (close < 0) {
        push('command', name, start, end); // the parser reports the missing or unclosed braces
      } else {
        const inner = source.slice(j + 1, close - 1);
        if (inner.trim() !== '') push('text', inner, start, close); // a blank \text{ } is only spacing
        end = close;
      }
    } else if (info?.role === 'env') {
      ENV_NAME_RE.lastIndex = end;
      const envName = ENV_NAME_RE.exec(source)?.[1];
      const endTag = envName === undefined ? '' : `\\end{${envName}}`;
      const at = endTag === '' ? -1 : source.indexOf(endTag, end);
      end = at < 0 ? source.length : at + endTag.length;
      push('env', source.slice(start, end), start, end);
    } else {
      push('command', name, start, end);
    }
    return end;
  };

  let i = 0;
  while (i < source.length) {
    const start = i;
    const c = source.charAt(i);
    if (SPACE.test(c) || c === '~') {
      i++;
    } else if (DIGIT.test(c) || (c === '.' && DIGIT.test(source.charAt(i + 1)))) {
      NUMBER_RE.lastIndex = i;
      const text = NUMBER_RE.exec(source)?.[0] ?? c;
      i += text.length;
      push('number', text, start, i);
    } else if (LETTER.test(c)) {
      i++;
      push('letter', c, start, i);
    } else if (c === '\\') {
      i = readCommand(start);
    } else {
      const alias = UNICODE_ALIASES.get(c);
      const kind = SINGLE.get(c);
      if (alias) {
        i++;
        push(alias.kind, alias.text, start, i);
      } else if (kind) {
        i++;
        push(kind, c, start, i);
      } else {
        i += (source.codePointAt(i) ?? 0) > 0xffff ? 2 : 1; // keep surrogate pairs whole
        push('symbol', source.slice(start, i), start, i);
      }
    }
  }
  push('eof', '', source.length, source.length);
  return out;
}

// ───────── messages (plain language, shown to the student next to the raw LaTeX) ─────────

interface BracketInfo { readonly name: string; readonly plural: string; readonly open: string; readonly close: string }
const BRACKETS: readonly BracketInfo[] = [
  { name: 'parenthesis', plural: 'parentheses', open: '(', close: ')' },
  { name: 'bracket', plural: 'brackets', open: '[', close: ']' },
  { name: 'brace', plural: 'braces', open: '{', close: '}' },
  { name: 'brace', plural: 'braces', open: '\\{', close: '\\}' },
];
const bracket = (text: string): BracketInfo =>
  BRACKETS.find((b) => b.open === text || b.close === text) ?? (BRACKETS[0] as BracketInfo);

const TYPED = ', so it is shown as typed.';
const PART_TYPED = ', so this part is shown as typed.';
const MSG = {
  empty: 'This equation is empty, so there is nothing to explore.',
  tooLong: `This equation is longer than ${MATH_LIMITS.maxChars} characters${TYPED}`,
  tooDeep: `This equation is nested too deeply to explore${TYPED}`,
  internal: `ClearPack hit a problem of its own while reading this equation${TYPED}`,
  endsEarly: `This equation ends before it is finished${TYPED}`,
  emptyBraces: `This equation has empty braces {} where a value should be${TYPED}`,
  unclosed: (open: string): string => {
    const b = bracket(open);
    return `This equation has an opening ${b.name} ${b.open} with no matching closing ${b.name} ${b.close}${TYPED}`;
  },
  extraCloser: (close: string): string => {
    const b = bracket(close);
    return `This equation has a closing ${b.name} ${b.close} with no matching opening ${b.name} ${b.open}${TYPED}`;
  },
  emptyGroup: (open: string): string => {
    const b = bracket(open);
    return `This equation has empty ${b.plural} ${b.open}${b.close} where a value should be${TYPED}`;
  },
  missingAfter: (what: string): string => `This equation is missing a part after ${what}${TYPED}`,
  nothingBefore: (what: string): string => `This equation has ${what} with nothing before it${TYPED}`,
  misplaced: (what: string): string => (what === '&'
    ? `This equation uses &, which only works inside a table${TYPED}`
    : `This equation has "${what}" where a number or letter should be${TYPED}`),
  twice: (what: string): string => `This equation has two ${what} on the same part${TYPED}`,
  textBraces: (cmd: string): string => `The command ${cmd} needs its words in braces, like ${cmd}{m/s}${TYPED}`,
  unknownCommand: (cmd: string): string => `The command ${cmd} is not supported yet${PART_TYPED}`,
  environment: (name: string | undefined): string => (name === undefined
    ? `\\begin blocks are not supported yet${PART_TYPED}`
    : `The ${name} block (\\begin{${name}}) is not supported yet${PART_TYPED}`),
};

// ───────── parser ─────────

class MathSyntaxError extends Error {
  readonly reason: FallbackReason;
  readonly at: SourceSpan;
  constructor(reason: FallbackReason, message: string, at: SourceSpan) {
    super(message);
    this.reason = reason;
    this.at = at;
  }
}

const LOCAL_REASONS: ReadonlySet<FallbackReason> = new Set<FallbackReason>(['unknown-command', 'unsupported-environment']);
/** Placeholder id/role for parser drafts; finalize() assigns the real path ids and roles. */
const D = { id: '' as MathNodeId, role: 'root' as MathRole };
const span = (start: number, end: number): SourceSpan => ({ start, end });

function whole(source: string, id: MathId, reason: FallbackReason, message: string, at: SourceSpan): MathParseResult {
  const root: FallbackNode = { kind: 'fallback', id, role: 'root', span: span(0, source.length), raw: source, reason, message };
  return { root, issues: [{ reason, message, span: at, nodeId: id }] };
}

export function parseMath(source: string, id: MathId): MathParseResult {
  try {
    if (source.length > MATH_LIMITS.maxChars) return whole(source, id, 'too-long', MSG.tooLong, span(0, source.length));
    const tokens = tokenizeMath(source);
    if (tokens.length === 1) return whole(source, id, 'missing-argument', MSG.empty, span(0, source.length)); // only eof: blank or spacing
    const root = finalize(parseTokens(tokens, source), id, 'root', 0);
    const issues: MathIssue[] = [];
    walkMath(root, (n) => {
      if (n.kind === 'fallback') issues.push({ reason: n.reason, message: n.message, span: n.span, nodeId: n.id });
    });
    return { root, issues };
  } catch (e) {
    if (e instanceof MathSyntaxError) return whole(source, id, e.reason, e.message, e.at);
    return whole(source, id, 'internal-error', MSG.internal, span(0, source.length));
  }
}

function parseTokens(input: readonly MathToken[], source: string): MathNode {
  const toks = input.slice(); // arg() may split a number token in place
  let pos = 0;
  let depth = 0;
  let inIntegral = 0; // > 0 while reading an integral body: "d x" then ends the body
  let lastEnd = 0; // end of the last consumed token: every compound node ends here, closing braces included

  function peek(k = 0): MathToken { return toks[Math.min(pos + k, toks.length - 1)] as MathToken; }
  function next(): MathToken {
    const t = peek();
    if (pos < toks.length - 1) pos++;
    lastEnd = t.span.end;
    return t;
  }
  function typed(t: MathToken): string { return source.slice(t.span.start, t.span.end); }
  function fail(reason: FallbackReason, message: string, at: MathToken = peek()): never {
    throw new MathSyntaxError(reason, message, at.span);
  }
  function enter(): void { if (++depth > MATH_LIMITS.maxDepth) fail('too-deep', MSG.tooDeep); }
  function isOpen(t: MathToken, text: string): boolean { return t.kind === 'open' && t.text === text; }
  function isClose(t: MathToken, text: string): boolean { return t.kind === 'close' && t.text === text; }
  function command(t: MathToken): CommandInfo | undefined { return t.kind === 'command' ? COMMANDS.get(t.text) : undefined; }
  function opInfo(t: MathToken): OpInfo | undefined {
    if (t.kind === 'op' || t.kind === 'rel') return ASCII_OPS.get(t.text);
    const c = command(t);
    return c?.role === 'op' ? c : undefined;
  }
  function isRel(t: MathToken): boolean { return opInfo(t)?.op === 'rel'; }
  function isAdd(t: MathToken): boolean { return opInfo(t)?.op === 'add'; }
  function isMul(t: MathToken): boolean { return opInfo(t)?.op === 'mul'; }
  function canStart(t: MathToken): boolean {
    switch (t.kind) {
      case 'number': case 'letter': case 'text': case 'env': case 'open': return true;
      case 'symbol': return t.text !== '&';
      case 'command': return command(t)?.role !== 'op';
      default: return false;
    }
  }
  function isDiffAhead(): boolean {
    if (inIntegral === 0) return false;
    const d = peek();
    const v = peek(1);
    const isD = (d.kind === 'letter' || d.kind === 'text') && d.text.trim() === 'd';
    return isD && (v.kind === 'letter' || command(v)?.role === 'ident');
  }
  /** Groups and arguments are self-contained: a "d x" inside them is not the integral's differential. */
  function nested<T>(read: () => T): T {
    const saved = inIntegral;
    inIntegral = 0;
    const result = read();
    inIntegral = saved;
    return result;
  }
  function signOf(t: MathToken): SignSymbol {
    if (t.text === '\\pm') return '±';
    if (t.text === '\\mp') return '∓';
    return t.text === '+' ? '+' : '-';
  }
  /** A sign with nothing after it, as in 0^+ (from the right) or x^{-}: a leaf, not a SignNode. */
  function loneSign(t: MathToken, at: SourceSpan): MathNode {
    const sign = signOf(t);
    const text = sign === '-' ? '\u2212' : sign;
    return { ...D, kind: 'symbol', span: at, text, spoken: SIGN_WORD[sign] };
  }
  function opLeaf(t: MathToken): MathNode {
    const o = opInfo(t);
    if (!o) return fail('internal-error', MSG.internal, t);
    return { ...D, kind: 'op', span: t.span, op: o.op, text: o.text, spoken: o.spoken };
  }
  function row(rowKind: RowKind, kids: readonly MathNode[]): MathNode {
    if (kids.length === 1) return kids[0] as MathNode;
    return { ...D, kind: 'row', span: span((kids[0] as MathNode).span.start, lastEnd), rowKind, children: kids };
  }

  function expr(): MathNode {
    enter();
    const kids = [additive()];
    while (isRel(peek())) kids.push(opLeaf(next()), additive());
    depth--;
    return row('relation', kids);
  }
  function additive(): MathNode {
    const kids = [signed()];
    while (isAdd(peek())) kids.push(opLeaf(next()), signed());
    return row('sum', kids);
  }
  function signed(): MathNode {
    const t = peek();
    if (!isAdd(t)) return term();
    next();
    enter();
    const operand = signed();
    depth--;
    return { ...D, kind: 'sign', span: span(t.span.start, lastEnd), sign: signOf(t), operand };
  }
  function term(): MathNode {
    const kids = [power()];
    for (;;) {
      const before = pos;
      const t = peek();
      if (isMul(t)) kids.push(opLeaf(next()), isAdd(peek()) ? signed() : power());
      else if (canStart(t) && !isDiffAhead()) kids.push(power());
      else return row('product', kids);
      if (pos === before) fail('internal-error', MSG.internal); // never loop without consuming input
    }
  }
  function power(): MathNode { return scripts(primary()); }
  function scripts(base: MathNode): MathNode {
    let sub: MathNode | null = null;
    let sup: MathNode | null = null;
    while (peek().kind === 'sup' || peek().kind === 'sub') {
      const s = next();
      if (s.kind === 'sup') {
        if (sup) fail('unexpected-token', MSG.twice('exponents'), s);
        sup = arg('^');
      } else {
        if (sub) fail('unexpected-token', MSG.twice('subscripts'), s);
        sub = arg('_');
      }
    }
    if (!sub && !sup) return base;
    return { ...D, kind: 'script', span: span(base.span.start, lastEnd), base, sub, sup };
  }
  /** A LaTeX argument: {...} or a single token, so x^23 is x^{2}3. */
  function arg(after: string): MathNode {
    const t = peek();
    if (isOpen(t, '{')) {
      if (isAdd(peek(1)) && isClose(peek(2), '}')) {
        next();
        const s = next();
        next();
        return loneSign(s, span(t.span.start, lastEnd));
      }
      next();
      if (isClose(peek(), '}')) fail('missing-argument', MSG.emptyBraces, t);
      const inner = nested(expr);
      if (!isClose(peek(), '}')) fail('unbalanced', MSG.unclosed('{'), t);
      next();
      return inner;
    }
    if (t.kind === 'number' && t.text.length > 1 && DIGIT.test(t.text.charAt(0))) {
      toks[pos] = { kind: 'number', text: t.text.slice(1), span: span(t.span.start + 1, t.span.end) };
      lastEnd = t.span.start + 1;
      return { ...D, kind: 'number', span: span(t.span.start, t.span.start + 1), value: t.text.charAt(0) };
    }
    if (isAdd(t)) { // x^-1: students mean x^{-1}
      next();
      if (!canStart(peek())) return loneSign(t, t.span);
      enter();
      const operand = arg(after);
      depth--;
      return { ...D, kind: 'sign', span: span(t.span.start, lastEnd), sign: signOf(t), operand };
    }
    if (!canStart(t)) fail('missing-argument', MSG.missingAfter(after), t);
    return primary();
  }
  function primary(): MathNode {
    enter();
    const node = atom(peek());
    depth--;
    return node;
  }
  function atom(t: MathToken): MathNode {
    switch (t.kind) {
      case 'number': next(); return { ...D, kind: 'number', span: t.span, value: t.text };
      case 'letter': next(); return { ...D, kind: 'ident', span: t.span, text: t.text, spoken: letterSpoken(t.text) };
      case 'text': next(); return { ...D, kind: 'text', span: t.span, text: t.text };
      case 'env': {
        next();
        const name = /^\\begin\s*\{([A-Za-z*]+)\}/.exec(t.text)?.[1];
        return { ...D, kind: 'fallback', span: t.span, raw: t.text, reason: 'unsupported-environment', message: MSG.environment(name) };
      }
      case 'symbol':
        if (t.text === '&') return fail('unexpected-token', MSG.misplaced('&'), t);
        next();
        return { ...D, kind: 'symbol', span: t.span, text: t.text, spoken: SYMBOL_SPEECH.get(t.text) ?? t.text };
      case 'open': return group(t);
      case 'command': return commandNode(t);
      case 'close': return fail('unbalanced', MSG.extraCloser(t.text), t);
      case 'sup': case 'sub': return fail('unexpected-token', MSG.nothingBefore(t.text), t);
      case 'eof': return fail('missing-argument', MSG.endsEarly, t);
      default: return fail('unexpected-token', MSG.misplaced(typed(t)), t);
    }
  }
  function group(open: MathToken): MathNode {
    next();
    const want = bracket(open.text).close;
    if (isClose(peek(), want)) fail('missing-argument', MSG.emptyGroup(open.text), open);
    const inner = nested(expr);
    if (!isClose(peek(), want)) fail('unbalanced', MSG.unclosed(open.text), open);
    const close = next();
    if (open.text === '{') return inner; // bare braces only group
    const delim = open.text === '(' ? 'paren' : open.text === '[' ? 'bracket' : 'brace';
    return { ...D, kind: 'group', span: span(open.span.start, close.span.end), delim, content: inner };
  }
  function commandNode(t: MathToken): MathNode {
    const c = command(t);
    next();
    if (!c) return unknownCommand(t);
    switch (c.role) {
      case 'frac': {
        const num = arg(typed(t));
        const den = arg(typed(t));
        return { ...D, kind: 'frac', span: span(t.span.start, lastEnd), num, den };
      }
      case 'sqrt': {
        let index: MathNode | null = null;
        if (isOpen(peek(), '[')) {
          const open = next();
          if (isClose(peek(), ']')) fail('missing-argument', MSG.emptyGroup('['), open);
          index = nested(expr);
          if (!isClose(peek(), ']')) fail('unbalanced', MSG.unclosed('['), open);
          next();
        }
        const radicand = arg(typed(t));
        return { ...D, kind: 'sqrt', span: span(t.span.start, lastEnd), index, radicand };
      }
      case 'fn': {
        // Only \log takes a subscript (its base). \sin_1 x stays a subscripted name followed by its input.
        if (peek().kind === 'sub' && c.name !== 'log') {
          return scripts({ ...D, kind: 'ident', span: t.span, text: c.text, spoken: c.spoken });
        }
        let sub: MathNode | null = null;
        let sup: MathNode | null = null;
        while (peek().kind === 'sub' || peek().kind === 'sup') {
          const s = next();
          if (s.kind === 'sub') {
            if (sub || c.name !== 'log') fail('unexpected-token', MSG.misplaced(typed(s)), s);
            sub = arg(typed(s));
          } else {
            if (sup) fail('unexpected-token', MSG.misplaced(typed(s)), s);
            sup = arg(typed(s));
          }
        }
        const input = isAdd(peek()) ? signed() : canStart(peek()) ? power() : fail('missing-argument', MSG.missingAfter(typed(t)), t);
        return { ...D, kind: 'fn', span: span(t.span.start, lastEnd), name: c.name, sub, sup, arg: input };
      }
      case 'bigop': {
        let lower: MathNode | null = null;
        let upper: MathNode | null = null;
        while (peek().kind === 'sub' || peek().kind === 'sup') {
          const s = next();
          if (s.kind === 'sub') {
            if (lower) fail('unexpected-token', MSG.twice('lower limits'), s);
            lower = arg('_');
          } else {
            if (upper) fail('unexpected-token', MSG.twice('upper limits'), s);
            upper = arg('^');
          }
        }
        let body: MathNode | null = null;
        let differential: IdentNode | null = null;
        if (c.op === 'int') {
          inIntegral++;
          if (!isDiffAhead() && (canStart(peek()) || isAdd(peek()))) body = additive();
          if (isDiffAhead()) differential = readDifferential();
          inIntegral--;
        } else if (isAdd(peek())) {
          body = signed();
        } else if (canStart(peek())) {
          body = term();
        } else {
          fail('missing-argument', MSG.missingAfter(typed(t)), t);
        }
        return { ...D, kind: 'bigop', span: span(t.span.start, lastEnd), op: c.op, lower, upper, body, differential };
      }
      case 'ident': return { ...D, kind: 'ident', span: t.span, text: c.text, spoken: c.spoken };
      case 'accent': {
        const base = arg(typed(t));
        return { ...D, kind: 'accent', span: span(t.span.start, lastEnd), accent: c.accent, base };
      }
      case 'symbol': return { ...D, kind: 'symbol', span: t.span, text: c.text, spoken: c.spoken };
      case 'text': // the tokenizer leaves \text as a command only when its braces are missing or unclosed
        if (isOpen(peek(), '{')) fail('unbalanced', MSG.unclosed('{'), peek());
        return fail('missing-argument', MSG.textBraces(t.text), t);
      default: return fail('unexpected-token', MSG.misplaced(typed(t)), t);
    }
  }
  /** Unknown command: one local fallback leaf that swallows up to two {...} arguments (\vec{v}, \overset{a}{b}). */
  function unknownCommand(t: MathToken): MathNode {
    let end = t.span.end;
    for (let k = 0; k < 2 && isOpen(peek(), '{'); k++) {
      const open = peek();
      let level = 0;
      do {
        const x = next();
        if (x.kind === 'eof') fail('unbalanced', MSG.unclosed('{'), open);
        if (isOpen(x, '{')) level++;
        else if (isClose(x, '}')) level--;
        end = x.span.end;
      } while (level > 0);
    }
    return { ...D, kind: 'fallback', span: span(t.span.start, end), raw: source.slice(t.span.start, end), reason: 'unknown-command', message: MSG.unknownCommand(t.text) };
  }
  function readDifferential(): IdentNode {
    const d = next();
    const v = next();
    const c = command(v);
    const text = c?.role === 'ident' ? c.text : v.text;
    const spoken = c?.role === 'ident' ? c.spoken : letterSpoken(v.text);
    return { ...D, kind: 'ident', span: span(d.span.start, v.span.end), text, spoken };
  }

  const root = expr();
  const rest = peek();
  if (rest.kind === 'close') fail('unbalanced', MSG.extraCloser(rest.text), rest);
  if (rest.kind !== 'eof') fail('unexpected-token', MSG.misplaced(typed(rest)), rest);
  return root;
}

// ───────── tree structure ─────────

const present = (...nodes: ReadonlyArray<MathNode | null>): MathNode[] => nodes.filter((n): n is MathNode => n !== null);
const ROW_ROLE: Readonly<Record<RowKind, MathRole>> = { sum: 'term', product: 'factor', relation: 'side' };
const roleIf = (node: MathNode | null, role: MathRole): MathRole[] => (node ? [role] : []);

/** Children in reading order, which is also path-id order. Leaves have none. */
export function childrenOf(node: MathNode): readonly MathNode[] {
  switch (node.kind) {
    case 'row': return node.children;
    case 'sign': return [node.operand];
    case 'group': return [node.content];
    case 'frac': return [node.num, node.den];
    case 'sqrt': return present(node.index, node.radicand);
    case 'script': return present(node.base, node.sub, node.sup);
    case 'bigop': return present(node.lower, node.upper, node.body, node.differential);
    case 'fn': return present(node.sub, node.sup, node.arg);
    case 'accent': return [node.base];
    default: return [];
  }
}

/** The role each child must carry, aligned with childrenOf(). */
function childRoles(node: MathNode): readonly MathRole[] {
  switch (node.kind) {
    case 'row': return node.children.map((c) => (c.kind === 'op' ? 'operator' : ROW_ROLE[node.rowKind]));
    case 'sign': return ['operand'];
    case 'group': return ['content'];
    case 'frac': return ['numerator', 'denominator'];
    case 'sqrt': return [...roleIf(node.index, 'index'), 'radicand'];
    case 'script': return ['base', ...roleIf(node.sub, 'subscript'), ...roleIf(node.sup, 'superscript')];
    case 'bigop': return [...roleIf(node.lower, 'lowerLimit'), ...roleIf(node.upper, 'upperLimit'), ...roleIf(node.body, 'body'), ...roleIf(node.differential, 'differential')];
    case 'fn': return [...roleIf(node.sub, 'logBase'), ...roleIf(node.sup, 'superscript'), 'argument'];
    case 'accent': return ['accented'];
    default: return [];
  }
}

/** Assigns path ids and roles; also enforces the tree-depth limit, so every caller can recurse safely. */
function finalize(node: MathNode, id: MathNodeId, role: MathRole, depth: number): MathNode {
  if (depth > MATH_LIMITS.maxDepth) throw new MathSyntaxError('too-deep', MSG.tooDeep, node.span);
  const roles = childRoles(node);
  const kids = childrenOf(node).map((c, i) => finalize(c, `${id}-${i}` as MathNodeId, roles[i] as MathRole, depth + 1));
  let k = 0;
  const take = (): MathNode => kids[k++] as MathNode;
  const takeIf = (had: MathNode | null): MathNode | null => (had ? take() : null);
  // Object literal properties evaluate left to right, so take() hands out children in childrenOf() order.
  switch (node.kind) {
    case 'row': return { ...node, id, role, children: kids };
    case 'sign': return { ...node, id, role, operand: take() };
    case 'group': return { ...node, id, role, content: take() };
    case 'frac': return { ...node, id, role, num: take(), den: take() };
    case 'sqrt': return { ...node, id, role, index: takeIf(node.index), radicand: take() };
    case 'script': return { ...node, id, role, base: take(), sub: takeIf(node.sub), sup: takeIf(node.sup) };
    case 'bigop': return {
      ...node, id, role, lower: takeIf(node.lower), upper: takeIf(node.upper), body: takeIf(node.body),
      differential: takeIf(node.differential) as IdentNode | null,
    };
    case 'fn': return { ...node, id, role, sub: takeIf(node.sub), sup: takeIf(node.sup), arg: take() };
    case 'accent': return { ...node, id, role, base: take() };
    default: return { ...node, id, role };
  }
}

/** Pre-order walk (iterative, so a deep tree cannot overflow the stack). */
export function walkMath(root: MathNode, visit: (node: MathNode, depth: number, parent: MathNode | null) => void): void {
  const stack: Array<readonly [MathNode, number, MathNode | null]> = [[root, 0, null]];
  for (let top = stack.pop(); top; top = stack.pop()) {
    const [node, depth, parent] = top;
    visit(node, depth, parent);
    const kids = childrenOf(node);
    for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i] as MathNode, depth + 1, node]);
  }
}

const INDEX = /^(?:0|[1-9][0-9]*)$/;

/** Follows the path segments of `id` from the root; null for any id that is not in this tree. */
export function findMathNode(root: MathNode, id: MathNodeId): MathNode | null {
  if (id === root.id) return root;
  const prefix = `${root.id}-`;
  if (!id.startsWith(prefix)) return null;
  let node = root;
  for (const part of id.slice(prefix.length).split('-')) {
    const child = INDEX.test(part) ? childrenOf(node)[Number(part)] : undefined;
    if (!child) return null;
    node = child;
  }
  return node.id === id ? node : null;
}

export function parentId(id: MathNodeId): MathNodeId | null {
  const cut = id.lastIndexOf('-');
  return cut < 0 ? null : (id.slice(0, cut) as MathNodeId);
}

function rowErrors(row: RowNode, at: string): string[] {
  const errors: string[] = [];
  const kids = row.children;
  if (kids.length < 2) errors.push(`${at}: row with ${kids.length} children`);
  const want: OpClass = row.rowKind === 'sum' ? 'add' : row.rowKind === 'relation' ? 'rel' : 'mul';
  kids.forEach((c, i) => {
    const isOp = c.kind === 'op';
    if (c.kind === 'op' && c.op !== want) errors.push(`${at}: ${c.op} operator in a ${row.rowKind} row`);
    if (row.rowKind !== 'product' && isOp !== (i % 2 === 1)) errors.push(`${at}: operands and operators do not alternate`);
    if (isOp && (i === 0 || i === kids.length - 1 || kids[i - 1]?.kind === 'op')) errors.push(`${at}: misplaced operator at ${i}`);
  });
  return errors;
}

/** Invariant checker for tests and fuzzing: [] means valid. Never throws. */
export function validateMathTree(root: MathNode, id: MathId): readonly string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  const visit = (n: MathNode, expect: string, role: MathRole, depth: number, parent: MathNode | null): void => {
    if (depth > MATH_LIMITS.maxDepth) {
      errors.push(`${expect}: deeper than ${MATH_LIMITS.maxDepth}`);
      return;
    }
    if (n.id !== expect) errors.push(`${expect}: has id ${n.id}`);
    if (seen.has(n.id)) errors.push(`${n.id}: duplicate id`);
    seen.add(n.id);
    if (n.role !== role) errors.push(`${expect}: role ${n.role}, expected ${role}`);
    if (!(n.span.start >= 0 && n.span.end >= n.span.start)) errors.push(`${expect}: bad span`);
    if (n.kind === 'op' && parent?.kind !== 'row') errors.push(`${expect}: operator outside a row`);
    if (n.kind === 'row') errors.push(...rowErrors(n, expect));
    if (n.kind === 'script' && !n.sub && !n.sup) errors.push(`${expect}: script without sub or sup`);
    if (n.kind === 'bigop' && n.differential && n.differential.kind !== 'ident') errors.push(`${expect}: differential is not an identifier`);
    if (n.kind === 'fallback') {
      if (n.message.trim() === '') errors.push(`${expect}: fallback without a message`);
      if (parent && !LOCAL_REASONS.has(n.reason)) errors.push(`${expect}: whole-expression reason ${n.reason} below the root`);
    }
    const roles = childRoles(n);
    childrenOf(n).forEach((c, i) => visit(c, `${expect}-${i}`, roles[i] as MathRole, depth + 1, n));
  };
  try {
    visit(root, id, 'root', 0, null);
  } catch {
    errors.push('malformed tree');
  }
  return errors;
}
