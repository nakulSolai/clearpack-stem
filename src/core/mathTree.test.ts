import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MATH_LIMITS, childrenOf, findMathNode, parentId, parseMath, tokenizeMath, validateMathTree, walkMath } from './mathTree.ts';
import type { FallbackReason, MathId, MathNode, MathNodeId } from './types.ts';

const SPEC = '\\frac{-b + \\sqrt{b^2 - 4ac}}{2a}';

const at = (root: MathNode, id: MathNodeId): MathNode => {
  const node = findMathNode(root, id);
  assert.ok(node, `no node ${id}`);
  return node;
};
const clean = (src: string, id: MathId = 'm1'): MathNode => {
  const { root, issues } = parseMath(src, id);
  assert.deepEqual(issues, [], `${src}: ${JSON.stringify(issues)}`);
  assert.deepEqual(validateMathTree(root, id), [], src);
  return root;
};
const shape = (n: MathNode): string => `${n.id} ${n.role} ${n.kind}`;

/** The viewer's arrow keys, reduced to the tree helpers: Down = first child, Up = parent, Left/Right = siblings. */
type Key = 'Down' | 'Up' | 'Left' | 'Right';
function press(root: MathNode, from: MathNode, key: Key): MathNode {
  if (key === 'Down') return childrenOf(from)[0] ?? from;
  const pid = parentId(from.id);
  const parent = pid === null ? null : findMathNode(root, pid);
  if (!parent) return from;
  if (key === 'Up') return parent;
  const siblings = childrenOf(parent);
  const i = siblings.indexOf(from);
  return siblings[key === 'Right' ? i + 1 : i - 1] ?? from;
}

test('spec equation: tree shape', () => {
  const root = clean(SPEC);
  assert.equal(root.kind, 'frac');
  const [num, den] = childrenOf(root);
  assert.ok(num?.kind === 'row' && den?.kind === 'row');
  assert.equal(num.rowKind, 'sum');
  assert.deepEqual(num.children.map((c) => c.kind), ['sign', 'op', 'sqrt']);
  const [negB, plus, sqrt] = num.children;
  assert.ok(negB?.kind === 'sign' && plus?.kind === 'op' && sqrt?.kind === 'sqrt');
  assert.equal(negB.sign, '-');
  assert.equal(negB.operand.kind, 'ident');
  assert.equal(plus.text, '+');
  assert.equal(plus.op, 'add');
  assert.equal(sqrt.index, null);
  assert.ok(sqrt.radicand.kind === 'row' && sqrt.radicand.rowKind === 'sum');
  assert.equal(sqrt.radicand.role, 'radicand');
  // 4ac is an implicit product: three factors, no operator leaves
  const fourAC = at(root, 'm1-0-2-0-2');
  assert.ok(fourAC.kind === 'row' && fourAC.rowKind === 'product');
  assert.deepEqual(fourAC.children.map((c) => c.kind), ['number', 'ident', 'ident']);
  assert.equal(den.rowKind, 'product');
  assert.equal(den.role, 'denominator');
});

test('spec equation: Down, Down, Right, Right, Down visits numerator, -b, +, sqrt, radicand', () => {
  const root = clean(SPEC);
  let cur = root;
  const visited: MathNode[] = [];
  for (const key of ['Down', 'Down', 'Right', 'Right', 'Down'] as const) {
    cur = press(root, cur, key);
    visited.push(cur);
  }
  assert.deepEqual(visited.map(shape), [
    'm1-0 numerator row',
    'm1-0-0 term sign',
    'm1-0-1 operator op',
    'm1-0-2 term sqrt',
    'm1-0-2-0 radicand row',
  ]);
  const numerator = visited[0] as MathNode;
  assert.equal(shape(press(root, numerator, 'Right')), 'm1-1 denominator row');
  assert.equal(press(root, numerator, 'Left'), numerator, 'no sibling before the numerator');
  assert.equal(shape(press(root, cur, 'Up')), 'm1-0-2 term sqrt');
  let up = cur;
  for (let k = 0; k < 6; k++) up = press(root, up, 'Up');
  assert.equal(up, root, 'Up stops at the whole equation');
  assert.equal(parentId('m1-0-2-0'), 'm1-0-2');
  assert.equal(parentId('m1'), null);
});

test('path ids follow childrenOf() order and roles match the parent part', () => {
  const root = clean('x_{i}^{2} + \\sum_{k=1}^{n} k + \\int_0^1 f\\,dx + \\sin^2 \\theta + \\sqrt[3]{y}');
  const seen: string[] = [];
  walkMath(root, (node, depth, parent) => {
    seen.push(node.id);
    assert.equal(depth, node.id.split('-').length - 1);
    assert.equal(parent?.id ?? null, parentId(node.id));
    childrenOf(node).forEach((c, i) => assert.equal(c.id, `${node.id}-${i}`));
  });
  assert.equal(new Set(seen).size, seen.length);
  assert.deepEqual(childrenOf(at(root, 'm1-0')).map((n) => n.role), ['base', 'subscript', 'superscript']);
  assert.deepEqual(childrenOf(at(root, 'm1-2')).map((n) => n.role), ['lowerLimit', 'upperLimit', 'body']);
  assert.deepEqual(childrenOf(at(root, 'm1-4')).map((n) => n.role), ['lowerLimit', 'upperLimit', 'body', 'differential']);
  assert.deepEqual(childrenOf(at(root, 'm1-6')).map((n) => n.role), ['superscript', 'argument']);
  assert.deepEqual(childrenOf(at(root, 'm1-8')).map((n) => n.role), ['index', 'radicand']);
});

test('walkMath is pre-order with depth and parent', () => {
  const root = clean('\\frac{a}{b+c}');
  const order: string[] = [];
  walkMath(root, (n, d, p) => order.push(`${n.id}@${d}<${p?.id ?? '-'}`));
  assert.deepEqual(order, ['m1@0<-', 'm1-0@1<m1', 'm1-1@1<m1', 'm1-1-0@2<m1-1', 'm1-1-1@2<m1-1', 'm1-1-2@2<m1-1']);
});

test('findMathNode returns null for ids outside the tree', () => {
  const root = clean(SPEC);
  assert.equal(findMathNode(root, 'm1'), root);
  assert.equal(at(root, 'm1-0-2-0').role, 'radicand');
  for (const id of ['m2', 'm1-9', 'm1-0-0-0-0', 'm1-x', 'm1--0', 'm1-01', 'm10', 'm1-'] as MathNodeId[]) {
    assert.equal(findMathNode(root, id), null, id);
  }
});

test('tokenizer: kinds, spans and Unicode aliases', () => {
  const kinds = (src: string): string => tokenizeMath(src).map((t) => `${t.kind}:${t.text}`).join(' ');
  assert.equal(kinds('x^{23}'), 'letter:x sup:^ open:{ number:23 close:} eof:');
  assert.equal(kinds('3.5a .5'), 'number:3.5 letter:a number:.5 eof:');
  assert.equal(kinds('\\frac\\,{a}'), 'command:\\frac open:{ letter:a close:} eof:');
  assert.equal(kinds('\\text{m/s}'), 'text:m/s eof:');
  assert.equal(kinds('\\begin{matrix}a&b\\end{matrix}+1'), 'env:\\begin{matrix}a&b\\end{matrix} op:+ number:1 eof:');
  assert.equal(kinds('\\left( x \\right.'), 'open:( letter:x eof:');
  assert.equal(kinds('a ≤ b × c − π'), 'letter:a command:\\le letter:b command:\\times letter:c op:- command:\\pi eof:');
  assert.equal(kinds('\\{ \\}'), 'open:\\{ close:\\} eof:');
  const astral = tokenizeMath('\uD835\uDC65!');
  assert.deepEqual(astral.map((t) => t.span), [{ start: 0, end: 2 }, { start: 2, end: 3 }, { start: 3, end: 3 }]);
  assert.deepEqual(tokenizeMath(''), [{ kind: 'eof', text: '', span: { start: 0, end: 0 } }]);
  const le = tokenizeMath('a≤b')[1];
  assert.deepEqual(le?.span, { start: 1, end: 2 }, 'an alias token spans the typed character');
});

const CLEAN_CASES = [
  'T = 2\\pi\\sqrt{\\frac{L}{g}}',
  '\\int_0^1 x^2\\,dx',
  '\\int_{0}^{\\pi} \\sin x \\, dx + 5',
  '\\sum_{i=1}^{n} i^2 = \\frac{n(n+1)(2n+1)}{6}',
  '\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1',
  '\\sqrt[3]{x^{n+1}} \\cdot y_{ij} - x^23',
  '\\delta g = g\\sqrt{\\left(\\frac{\\delta L}{L}\\right)^2 + \\left(2\\frac{\\delta T}{T}\\right)^2}',
  'v = 9.8\\,\\text{m/s}^2 \\times t',
  'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
  'a \\le b \\ne c \\approx d \\ge e',
  '\\prod_{k=1}^{n} k \\cdot \\exp(x) - \\ln 2 + \\log_2 n',
  '\\sec x \\csc x \\cot x',
  '\\{ a, b \\} \\times [0, 1]',
  '|x| + n! + f\'(x) + 30^\\circ',
  '\\int_0^{2\\pi} \\sin\\theta \\, d\\theta',
  '\\int \\mathrm{d}x',
  '\\Delta E \\propto \\omega^2',
];
for (const src of CLEAN_CASES) {
  test(`parses cleanly: ${src}`, () => {
    clean(src);
  });
}

test('grammar details', () => {
  // x^23 follows LaTeX: the exponent is the single digit 2, then 3 is a factor
  const x23 = clean('x^23');
  assert.ok(x23.kind === 'row' && x23.rowKind === 'product');
  const sup = at(x23, 'm1-0-1');
  assert.ok(sup.kind === 'number' && sup.value === '2' && sup.role === 'superscript');
  assert.ok(at(x23, 'm1-1').kind === 'number');
  // explicit products keep operator leaves; implicit ones do not
  const explicit = clean('2 \\cdot a \\times b');
  assert.ok(explicit.kind === 'row');
  assert.deepEqual(explicit.children.map((c) => c.kind), ['number', 'op', 'ident', 'op', 'ident']);
  // precedence: relation > sum > sign > product > scripts
  const p = clean('y = -2x^2 + 1');
  assert.equal(shape(p), 'm1 root row');
  assert.equal(shape(at(p, 'm1-2')), 'm1-2 side row');
  assert.equal(shape(at(p, 'm1-2-0')), 'm1-2-0 term sign');
  assert.equal(shape(at(p, 'm1-2-0-0')), 'm1-2-0-0 operand row');
  assert.equal(shape(at(p, 'm1-2-0-0-1')), 'm1-2-0-0-1 factor script');
  // bare braces only group; () [] \{\} make GroupNodes
  assert.equal(clean('{x}').kind, 'ident');
  assert.deepEqual(['(x)', '[x]', '\\{x\\}'].map((s) => { const g = clean(s); return g.kind === 'group' ? g.delim : g.kind; }), ['paren', 'bracket', 'brace']);
  // the integral picks up dx as its differential; a sum's body is one product
  const integral = clean('\\int_0^1 x^2 dx + 1');
  const bigop = at(integral, 'm1-0');
  assert.ok(bigop.kind === 'bigop' && bigop.differential?.text === 'x' && bigop.differential.role === 'differential');
  const sum = at(clean('\\sum_i a_i + 1'), 'm1-0');
  assert.ok(sum.kind === 'bigop' && sum.body?.kind === 'script');
  // functions take one factor, with an optional power
  const fn = clean('\\sin^2 x');
  assert.ok(fn.kind === 'fn' && fn.name === 'sin' && fn.sup?.kind === 'number' && fn.arg.kind === 'ident');
  // \log_2 n: the base is the function's subscript; children are base, then input
  const log = clean('\\log_2 n');
  assert.ok(log.kind === 'fn' && log.name === 'log' && log.sub?.kind === 'number' && log.sup === null && log.arg.kind === 'ident');
  assert.deepEqual(childrenOf(log).map((c) => [c.id, c.role]), [['m1-0', 'logBase'], ['m1-1', 'argument']]);
  // \log_2^3 x keeps base and power; a second base is an error
  const logPow = clean('\\log_2^3 x');
  assert.ok(logPow.kind === 'fn' && logPow.sub !== null && logPow.sup !== null);
  assert.equal(parseMath('\\log_2_3 x', 'm1').root.kind, 'fallback');
  // accents cover any part and are a navigable node with one child
  const vec = clean('\\vec{AB}');
  assert.ok(vec.kind === 'accent' && vec.accent === 'vec' && vec.base.kind === 'row');
  assert.deepEqual(childrenOf(vec).map((c) => c.role), ['accented']);
  const over = clean('\\overline{z}');
  assert.ok(over.kind === 'accent' && over.accent === 'bar');
  // x^-1 reads as x^{-1}
  const inv = at(clean('x^-1'), 'm1-1');
  assert.ok(inv.kind === 'sign' && inv.sign === '-');
  // \pm and \mp as leading signs
  const pm = clean('\\mp a');
  assert.ok(pm.kind === 'sign' && pm.sign === '∓');
  // spacing, sizing and font commands vanish
  assert.equal(clean('\\mathbf{F}').kind, 'ident');
  assert.equal(clean('\\left( x \\right)').kind, 'group');
});

test('spans index the LaTeX source', () => {
  const src = 'x + \\frac{a}{b}';
  const root = clean(src);
  const frac = at(root, 'm1-2');
  assert.equal(src.slice(frac.span.start, frac.span.end), '\\frac{a}{b}');
  assert.equal(src.slice(at(root, 'm1-2-1').span.start, at(root, 'm1-2-1').span.end), 'b');
  assert.deepEqual(root.span, { start: 0, end: src.length });
  const slice = (s: string, id: MathNodeId): string => { const n = at(parseMath(s, 'm1').root, id); return s.slice(n.span.start, n.span.end); };
  assert.equal(slice('x_{ij}^{n+1} + 1', 'm1-0'), 'x_{ij}^{n+1}');
  assert.equal(slice('x^23', 'm1-0'), 'x^2');
  assert.equal(slice('\\sqrt[3]{y} - 1', 'm1-0'), '\\sqrt[3]{y}');
  assert.equal(slice('\\int_0^{1} x\\,dx + 2', 'm1-0'), '\\int_0^{1} x\\,dx');
  assert.equal(slice('-\\frac{a}{b}', 'm1'), '-\\frac{a}{b}');
});

type Where = 'root' | 'local';
const MALFORMED: ReadonlyArray<readonly [string, FallbackReason, Where]> = [
  ['\\frac{a+b', 'unbalanced', 'root'],
  ['\\begin{matrix}a\\end{matrix}', 'unsupported-environment', 'local'],
  ['}', 'unbalanced', 'root'],
  ['^', 'unexpected-token', 'root'],
  ['\\frac{}{}', 'missing-argument', 'root'],
  ['\\sqrt', 'missing-argument', 'root'],
  ['\\foo{x}', 'unknown-command', 'local'],
  ['', 'missing-argument', 'root'],
  ['   \\quad ', 'missing-argument', 'root'],
  ['x^2^3', 'unexpected-token', 'root'],
  ['x_1_2', 'unexpected-token', 'root'],
  ['(x + 1', 'unbalanced', 'root'],
  ['(x]', 'unbalanced', 'root'],
  ['a + b}', 'unbalanced', 'root'],
  ['x =', 'missing-argument', 'root'],
  ['= x', 'unexpected-token', 'root'],
  ['a & b', 'unexpected-token', 'root'],
  ['\\sin', 'missing-argument', 'root'],
  ['\\sum', 'missing-argument', 'root'],
  ['\\text{abc', 'unbalanced', 'root'],
  ['\\text x', 'missing-argument', 'root'],
  ['\\sqrt[3', 'unbalanced', 'root'],
  ['()', 'missing-argument', 'root'],
  ['\\vec{v', 'unbalanced', 'root'],
];
for (const [src, reason, where] of MALFORMED) {
  test(`malformed (${reason}, ${where}): ${JSON.stringify(src)}`, () => {
    const r = parseMath(src, 'm3');
    assert.equal(r.issues.length, 1);
    const issue = r.issues[0];
    assert.ok(issue);
    assert.equal(issue.reason, reason);
    assert.equal(r.root.kind, 'fallback', 'a lone error is the whole tree');
    if (r.root.kind === 'fallback') {
      assert.equal(r.root.reason, reason);
      assert.equal(r.root.raw, src);
      assert.equal(r.root.message, issue.message);
    }
    assert.match(issue.message, where === 'root' ? /so it is shown as typed\.$|nothing to explore\.$/ : /so this part is shown as typed\.$/);
    assert.doesNotMatch(issue.message, /undefined/);
    assert.deepEqual(validateMathTree(r.root, 'm3'), []);
  });
}

test('an unbalanced brace gets the plain-language message from the spec', () => {
  assert.equal(parseMath('\\frac{a+b', 'm1').issues[0]?.message,
    'This equation has an opening brace { with no matching closing brace }, so it is shown as typed.');
});

test('local fallbacks keep the rest of the tree navigable', () => {
  for (const [src, reason, raw] of [
    ['y = \\foo{x} + 1', 'unknown-command', '\\foo{x}'],
    ['x = \\begin{matrix} a & b \\\\ c & d \\end{matrix} + 1', 'unsupported-environment', '\\begin{matrix} a & b \\\\ c & d \\end{matrix}'],
    ['x + \\overset{a}{b} = 2', 'unknown-command', '\\overset{a}{b}'],
  ] as const) {
    const { root, issues } = parseMath(src, 'm4');
    assert.deepEqual(validateMathTree(root, 'm4'), []);
    assert.ok(root.kind === 'row' && root.rowKind === 'relation', src);
    assert.equal(issues.length, 1);
    const issue = issues[0];
    assert.ok(issue);
    assert.equal(issue.reason, reason);
    const leaf = findMathNode(root, issue.nodeId);
    assert.ok(leaf?.kind === 'fallback' && leaf.raw === raw && childrenOf(leaf).length === 0);
    assert.equal(src.slice(issue.span.start, issue.span.end), raw);
    assert.equal(childrenOf(root).filter((c) => c.kind === 'op').length, 1, 'the relation and its sides survive');
  }
});

test('limits: 200 nested braces are too deep, over 4000 characters is too long', () => {
  const deep = parseMath('{'.repeat(200) + 'x' + '}'.repeat(200), 'm5');
  assert.equal(deep.root.kind, 'fallback');
  assert.equal(deep.issues[0]?.reason, 'too-deep');
  for (const src of ['x'.repeat(5000), '{'.repeat(5000)]) {
    const long = parseMath(src, 'm5');
    assert.equal(long.issues[0]?.reason, 'too-long');
  }
  const atLimit = parseMath('x+'.repeat(MATH_LIMITS.maxChars / 2 - 1) + 'xy', 'm5');
  assert.deepEqual(atLimit.issues, [], 'exactly maxChars still parses');
  for (const src of ['-'.repeat(3999) + 'x', '\\sin'.repeat(999), '('.repeat(1000) + 'x' + ')'.repeat(1000), '\\frac{1}{'.repeat(30) + 'x' + '}'.repeat(30)]) {
    const r = parseMath(src, 'm5');
    assert.equal(r.issues[0]?.reason, 'too-deep', src.slice(0, 20));
  }
  let depth = 0;
  walkMath(clean('\\frac{1}{'.repeat(12) + 'x' + '}'.repeat(12)), (_n, d) => { depth = Math.max(depth, d); });
  assert.ok(depth <= MATH_LIMITS.maxDepth && depth >= 12);
});

test('validateMathTree reports broken trees', () => {
  const root = clean('a + b');
  assert.ok(root.kind === 'row');
  const wrongId: MathNode = { ...root, children: [{ ...(root.children[0] as MathNode), id: 'm1-7' }, ...root.children.slice(1)] };
  assert.ok(validateMathTree(wrongId, 'm1').some((e) => e.includes('m1-7')));
  const shortRow: MathNode = { ...root, children: root.children.slice(0, 1) };
  assert.ok(validateMathTree(shortRow, 'm1').length > 0);
  const adjacentOps: MathNode = { ...root, children: [root.children[0] as MathNode, root.children[1] as MathNode, { ...(root.children[1] as MathNode), id: 'm1-2' }] };
  assert.ok(validateMathTree(adjacentOps, 'm1').length > 0);
  assert.ok(validateMathTree(root, 'm2').length > 0, 'root id must equal the MathId');
  assert.deepEqual(validateMathTree(null as unknown as MathNode, 'm1'), ['malformed tree']);
});
