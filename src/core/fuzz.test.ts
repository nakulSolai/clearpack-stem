import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MATH_LIMITS, findMathNode, parseMath, tokenizeMath, validateMathTree, walkMath } from './mathTree.ts';
import { kindLabel, partLabel, speak, treeItemName } from './mathSpeech.ts';
import type { FallbackReason, MathId, MathParseResult, PartLabel } from './types.ts';

/** mulberry32: a tiny seeded PRNG, so every run fuzzes the same inputs. */
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALPHABET = [
  '0', '1', '2', '34', '5.6', '.', 'x', 'y', 'a', 'b', 'd', 'n', 'T',
  '+', '-', '=', '<', '*', '/', '^', '_', '{', '}', '(', ')', '[', ']', ' ', '  ',
  '\\frac', '\\sqrt', '\\sum', '\\int', '\\lim', '\\sin', '\\log', '\\pi', '\\alpha', '\\cdot', '\\pm', '\\le', '\\to', '\\infty',
  '\\foo', '\\vec', '\\begin{matrix}', '\\end{matrix}', '\\text{', '\\mathrm{d}', '\\left(', '\\right)', '\\left.', '\\{', '\\}',
  '\\,', '\\', '\\\\', '&', ',', "'", '!', '|', '≤', '×', '−', 'π', '𝑥', '\uD835', '%', '~',
];
const WHOLE: ReadonlySet<FallbackReason> = new Set<FallbackReason>(['unbalanced', 'unexpected-token', 'missing-argument', 'too-deep', 'too-long', 'internal-error']);
const PARTS: ReadonlySet<PartLabel> = new Set<PartLabel>(['', 'numerator', 'denominator', 'inside the square root', 'inside the root',
  'root index', 'base', 'exponent', 'subscript', 'lower limit', 'upper limit', 'body', 'variable of integration',
  'function input', 'inside the brackets', 'log base', 'under the accent']);

function parseOrExplain(src: string, id: MathId): MathParseResult {
  try {
    return parseMath(src, id);
  } catch (e) {
    throw new Error(`parseMath threw on ${JSON.stringify(src)}: ${String(e)}`);
  }
}

function checkInvariants(src: string, id: MathId, r: MathParseResult): void {
  const where = JSON.stringify(src);
  assert.deepEqual(validateMathTree(r.root, id), [], where);
  assert.ok(!r.issues.some((i) => i.reason === 'internal-error'), `internal-error on ${where}`);
  if (r.root.kind === 'fallback' && WHOLE.has(r.root.reason)) assert.equal(r.issues.length, 1, where);
  let fallbacks = 0;
  walkMath(r.root, (node, _depth, parent) => {
    if (node.kind === 'fallback') fallbacks++;
    assert.ok(node.span.start >= 0 && node.span.end <= src.length, `span out of range on ${where}`);
    if (parent) assert.ok(node.span.start >= parent.span.start && node.span.end <= parent.span.end, `${node.id} spills out of its parent on ${where}`);
    const spoken = speak(node);
    assert.ok(spoken.length > 0 && !/undefined|\[object/.test(spoken), `speech ${JSON.stringify(spoken)} on ${where}`);
    assert.ok(treeItemName(node, parent).length > 0, where);
    assert.ok(kindLabel(node).length > 0, where);
    assert.ok(PARTS.has(partLabel(node, parent)), where);
  });
  assert.equal(r.issues.length, fallbacks, `one issue per fallback node on ${where}`);
  for (const issue of r.issues) {
    const leaf = findMathNode(r.root, issue.nodeId);
    assert.ok(leaf?.kind === 'fallback' && leaf.reason === issue.reason && leaf.message === issue.message, where);
    assert.ok(issue.message.length > 0 && issue.span.start >= 0 && issue.span.end <= src.length, where);
  }
}

test('fuzz: 5000 seeded inputs never throw and keep every tree invariant', (t) => {
  const rnd = prng(0x2f6b1d);
  const pick = (): string => ALPHABET[Math.floor(rnd() * ALPHABET.length)] as string;
  const started = performance.now();
  let wholeFallbacks = 0;
  let localFallbacks = 0;
  let cleanParses = 0;
  for (let k = 0; k < 5000; k++) {
    const length = k % 25 === 0 ? 40 + Math.floor(rnd() * 160) : 1 + Math.floor(rnd() * 16);
    let src = '';
    for (let j = 0; j < length; j++) src += pick();

    const tokens = tokenizeMath(src);
    assert.equal(tokens[tokens.length - 1]?.kind, 'eof');
    tokens.forEach((tok, i) => {
      assert.ok(tok.span.start <= tok.span.end && tok.span.end <= src.length);
      if (i > 0) assert.ok(tok.span.start >= (tokens[i - 1]?.span.end ?? 0), 'tokens never overlap');
    });

    const r = parseOrExplain(src, 'm7');
    checkInvariants(src, 'm7', r);
    if (k % 50 === 0) assert.deepEqual(parseMath(src, 'm7'), r, 'deterministic');
    if (r.root.kind === 'fallback' && WHOLE.has(r.root.reason)) wholeFallbacks++;
    else if (r.issues.length > 0) localFallbacks++;
    else cleanParses++;
  }
  const ms = performance.now() - started;
  t.diagnostic(`5000 inputs in ${ms.toFixed(0)} ms: ${cleanParses} clean, ${localFallbacks} with local fallbacks, ${wholeFallbacks} whole-expression fallbacks, 0 throws`);
  assert.ok(cleanParses > 100 && localFallbacks > 100 && wholeFallbacks > 100, 'the alphabet exercises every outcome');
  assert.ok(ms < 5000, `fuzz took ${ms.toFixed(0)} ms`);
});

test('fuzz: inputs around the length limit stay total and fast', () => {
  const rnd = prng(0xc1ea7);
  for (let k = 0; k < 40; k++) {
    let src = '';
    const target = MATH_LIMITS.maxChars - 200 + Math.floor(rnd() * 400);
    while (src.length < target) src += ALPHABET[Math.floor(rnd() * ALPHABET.length)];
    const started = performance.now();
    const r = parseOrExplain(src, 'm8');
    assert.ok(performance.now() - started < 500, 'under the verify:pack per-input budget');
    checkInvariants(src, 'm8', r);
    if (src.length > MATH_LIMITS.maxChars) assert.equal(r.issues[0]?.reason, 'too-long');
  }
});
