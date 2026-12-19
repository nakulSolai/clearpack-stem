import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findMathNode, parentId, parseMath, walkMath } from './mathTree.ts';
import { kindLabel, partLabel, speak, treeItemName } from './mathSpeech.ts';
import type { MathNode, MathNodeId } from './types.ts';

const tree = (src: string): MathNode => {
  const { root, issues } = parseMath(src, 'm1');
  assert.deepEqual(issues, [], src);
  return root;
};
const node = (root: MathNode, id: MathNodeId): MathNode => {
  const n = findMathNode(root, id);
  assert.ok(n, id);
  return n;
};
const parentOf = (root: MathNode, n: MathNode): MathNode | null => {
  const pid = parentId(n.id);
  return pid === null ? null : findMathNode(root, pid);
};
const nameAt = (root: MathNode, id: MathNodeId): string => {
  const n = node(root, id);
  return treeItemName(n, parentOf(root, n));
};

const SPEC = '\\frac{-b + \\sqrt{b^2 - 4ac}}{2a}';
const SPEC_SPEECH = 'fraction, numerator: negative b plus square root of b squared minus 4 a c, end root; denominator: 2 a; end fraction';

test('golden: the spec equation', () => {
  assert.equal(speak(tree(SPEC)), SPEC_SPEECH);
});

test('golden: the quadratic formula with x = and \\pm', () => {
  assert.equal(
    speak(tree('x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}')),
    'x equals fraction, numerator: negative b plus or minus square root of b squared minus 4 a c, end root; denominator: 2 a; end fraction',
  );
});

const GOLDENS: ReadonlyArray<readonly [string, string]> = [
  ['\\frac{1}{2}', 'fraction 1 over 2, end fraction'],
  ['\\frac12', 'fraction 1 over 2, end fraction'],
  ['\\sqrt[3]{x}', 'cube root of x, end root'],
  ['\\sqrt[n]{x+1}', 'root with index n of x plus 1, end root'],
  ['\\sqrt[n+1]{x}', 'root with index, n plus 1, end index, of x, end root'],
  ['x^2 + y_1', 'x squared plus y sub 1'],
  ['e^{-x}', 'e to the power of, negative x, end power'],
  ['x_{ij}^{n+1}', 'x subscript, i j, end subscript to the power of, n plus 1, end power'],
  ['x^23', 'x squared 3'],
  ['(a+b)^3', 'open paren a plus b close paren cubed'],
  ['{a+b}^2', 'base, a plus b, end base, squared'],
  ['\\sum_{i=1}^{n} i^2', 'sum from i equals 1 to n of i squared, end sum'],
  ['\\sum_{i=1}^n i^2 + 1', 'sum from i equals 1 to n of i squared, end sum plus 1'],
  ['\\int_0^1 x^2\\,dx', 'integral from 0 to 1 of x squared d x, end integral'],
  ['\\int_{0}^{\\infty} e^{-x}\\,dx = 1', 'integral from 0 to infinity of e to the power of, negative x, end power d x, end integral equals 1'],
  ['\\int_0^{2\\pi} \\sin\\theta \\, d\\theta', 'integral from 0 to 2 pi of sine of theta d theta, end integral'],
  ['\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1', 'limit as x approaches 0 of fraction, numerator: sine of x; denominator: x; end fraction, end limit equals 1'],
  ['\\sin^2 x + \\cos^2 x = 1', 'sine squared of x plus cosine squared of x equals 1'],
  ['\\sin{a+b}', 'sine of, a plus b, end sine'],
  ['\\exp(x) \\cdot \\ln 2', 'exponential of open paren x close paren times natural log of 2'],
  ['\\log_2 n', 'log base 2 of n'],
  ['\\log_{10} (x + 1)', 'log base 10 of open paren x plus 1 close paren'],
  ['\\log_{2a} x', 'log base, 2 a, end base, of x'],
  ['\\sin_1 x', 'sine sub 1 x'],
  ['\\alpha + \\Delta\\theta \\ne \\pi', 'alpha plus capital delta theta is not equal to pi'],
  ['T = 2\\pi\\sqrt{\\frac{L}{g}}', 'capital T equals 2 pi square root of fraction capital L over g, end fraction, end root'],
  ['a ≤ b × c − d', 'a is less than or equal to b times c minus d'],
  ['v = 9.8\\,\\text{m/s}^2', 'v equals 9.8 m/s squared'],
  ['x^-1', 'x to the power of, negative 1, end power'],
  ['30^\\circ + n! + x²', '30 degrees plus n factorial plus x squared'],
  ['\\prod_{k=1}^{n} k', 'product from k equals 1 to n of k, end product'],
  ['\\mathbf{F} = m\\mathbf{a}', 'capital F equals m a'],
  ['f(x, y)', 'f open paren x comma y close paren'],
  // One-sided limits and other lone script signs: a leaf, not a broken SignNode.
  ['\\lim_{h\\to 0^+} h', 'limit as h approaches 0 plus of h, end limit'],
  ['\\lim_{x \\to a^-} f(x)', 'limit as x approaches a minus of f open paren x close paren, end limit'],
  ['x^{+} + y_-', 'x plus plus y sub minus'],
  ["f^\\prime(x) + g^'", 'f prime open paren x close paren plus g prime'],
  // Accents stay inside the tree as accented identifiers.
  ['\\vec{F} = m\\vec{a}', 'vector capital F equals m vector a'],
  ['\\bar{x} + \\hat{y} + \\dot{\\theta} + \\ddot x + \\tilde{n}', 'x bar plus y hat plus theta dot plus x double dot plus n tilde'],
  ['\\overline{z}^2', 'z bar squared'],
];
for (const [src, expected] of GOLDENS) {
  test(`golden: ${src}`, () => assert.equal(speak(tree(src)), expected));
}

test('fallback speech names the problem and keeps the raw LaTeX', () => {
  assert.equal(speak(parseMath('\\frac{a+b', 'm1').root), 'unreadable math, shown as typed: \\frac{a+b');
  assert.equal(speak(parseMath('\\foo{x}', 'm1').root), 'unsupported math, shown as typed: \\foo{x}');
  assert.equal(
    speak(parseMath('y = \\foo{x} + 1', 'm1').root),
    'y equals unsupported math, shown as typed: \\foo{x}, end unsupported math plus 1',
  );
  assert.equal(speak(parseMath('', 'm1').root), 'empty math');
  // An accent over a compound part opens and closes, so the listener knows what it covers.
  const ab = parseMath('\\vec{AB} + 1', 'm1');
  assert.equal(speak(ab.root), 'vector over, capital A capital B, end vector plus 1');
  assert.deepEqual(ab.issues, []);
  assert.equal(speak(parseMath('\\overline{x + y}', 'm1').root), 'bar over, x plus y, end bar');
  assert.equal(speak(parseMath('\\bar{x}^2', 'm1').root), 'x bar squared');
});

test('treeItemName: plain-language part, then the speech', () => {
  const root = tree(SPEC);
  assert.equal(nameAt(root, 'm1'), SPEC_SPEECH);
  assert.equal(nameAt(root, 'm1-0'), 'numerator: negative b plus square root of b squared minus 4 a c, end root');
  assert.equal(nameAt(root, 'm1-0-0'), 'negative b');
  assert.equal(nameAt(root, 'm1-0-1'), 'plus');
  assert.equal(nameAt(root, 'm1-0-2'), 'square root of b squared minus 4 a c, end root');
  assert.equal(nameAt(root, 'm1-0-2-0'), 'inside the square root: b squared minus 4 a c');
  assert.equal(nameAt(root, 'm1-0-2-0-0-0'), 'base: b');
  assert.equal(nameAt(root, 'm1-0-2-0-0-1'), 'exponent: 2');
  assert.equal(nameAt(root, 'm1-1'), 'denominator: 2 a');
});

test('partLabel covers every part kind without position numbers', () => {
  const cases: ReadonlyArray<readonly [string, MathNodeId, string]> = [
    ['\\sqrt[3]{x}', 'm1-0', 'root index'],
    ['\\sqrt[3]{x}', 'm1-1', 'inside the root'],
    ['x_i', 'm1-1', 'subscript'],
    ['\\int_0^1 f\\,dx', 'm1-0', 'lower limit'],
    ['\\int_0^1 f\\,dx', 'm1-1', 'upper limit'],
    ['\\int_0^1 f\\,dx', 'm1-2', 'body'],
    ['\\int_0^1 f\\,dx', 'm1-3', 'variable of integration'],
    ['\\sin^2 x', 'm1-0', 'exponent'],
    ['\\sin^2 x', 'm1-1', 'function input'],
    ['(a+b)', 'm1-0', 'inside the brackets'],
    ['-a', 'm1-0', ''],
    ['a+b', 'm1-1', ''],
  ];
  for (const [src, id, expected] of cases) {
    const root = tree(src);
    const n = node(root, id);
    assert.equal(partLabel(n, parentOf(root, n)), expected, `${src} ${id}`);
  }
  assert.equal(partLabel(tree('x'), null), '');
  walkMath(tree('\\sum_{i=1}^{n} \\frac{x_i^2}{\\sqrt{i}} = \\int_0^1 \\sin^2 t \\, dt'), (n, _d, p) => {
    assert.doesNotMatch(treeItemName(n, p), /\b\d+ of \d+\b/);
  });
});

test('kindLabel gives a short kind word', () => {
  const k = (src: string, id: MathNodeId = 'm1'): string => kindLabel(node(tree(src), id));
  assert.equal(k('\\frac{a}{b}'), 'fraction');
  assert.equal(k('\\sqrt{x}'), 'square root');
  assert.equal(k('\\sqrt[3]{x}'), 'cube root');
  assert.equal(k('\\sqrt[n]{x}'), 'root');
  assert.equal(k('a + b + c'), 'sum of 3 terms');
  assert.equal(k('4ac'), 'product of 3 factors');
  assert.equal(k('x = 1'), 'equation');
  assert.equal(k('x < 1 \\le y'), 'inequality');
  assert.equal(k('x \\approx 1'), 'relation');
  assert.equal(k('x^2'), 'power');
  assert.equal(k('x_1'), 'subscript');
  assert.equal(k('x_1^2'), 'subscript and power');
  assert.equal(k('\\int x'), 'integral');
  assert.equal(k('\\lim_{x \\to 0} x'), 'limit');
  assert.equal(k('-x'), 'negative');
  assert.equal(k('(x)'), 'parentheses');
  assert.equal(k('\\cos x'), 'cosine');
  assert.equal(k('x'), 'x');
  assert.equal(k('a+b', 'm1-1'), 'plus');
  assert.equal(kindLabel(parseMath('\\foo', 'm1').root), 'unsupported math');
  assert.equal(kindLabel(parseMath('\\frac{', 'm1').root), 'unreadable math');
});
