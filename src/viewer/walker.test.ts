import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MathNode } from '../core/types.ts';
import { childrenOf, parseMath } from '../core/mathTree.ts';
import { partWord } from '../core/mathSpeech.ts';
import {
  createAnnouncer, crumbText, expandedPath, pathText, pathTo, walk, walkKeyOf, withVisit,
  type WalkEffect, type WalkKey, type WalkModel,
} from './walker.ts';

/** A WalkModel built from a real parsed tree, the way runtime.ts builds one from the rendered outline. */
function modelOf(source: string): WalkModel {
  const { root } = parseMath(source, 'm1');
  const parents = new Map<string, MathNode | null>();
  const nodes = new Map<string, MathNode>();
  const visit = (n: MathNode, parent: MathNode | null): void => {
    nodes.set(n.id, n);
    parents.set(n.id, parent);
    for (const c of childrenOf(n)) visit(c, n);
  };
  visit(root, null);
  return {
    root: root.id,
    parent: (id) => parents.get(id)?.id ?? null,
    children: (id) => { const n = nodes.get(id); return n ? childrenOf(n).map((c) => c.id) : []; },
    part: (id) => { const n = nodes.get(id); return n ? partWord(n, parents.get(id) ?? null) : ''; },
  };
}

const QUADRATIC = '\\frac{-b + \\sqrt{b^2 - 4ac}}{2a}';

/** Presses keys in order, applying focus effects (and memory) like the runtime does. */
function press(m: WalkModel, keys: readonly WalkKey[], start = m.root): { at: string; effects: WalkEffect[] } {
  let at = start;
  let memory: ReadonlyMap<string, string> = new Map();
  const effects: WalkEffect[] = [];
  for (const key of keys) {
    const fx = walk(m, at, key, memory);
    effects.push(fx);
    if (fx.kind === 'focus') {
      at = fx.id;
      memory = withVisit(m, memory, at);
    }
  }
  return { at, effects };
}

const focused = (effects: readonly WalkEffect[]): string[] => effects.flatMap((e) => (e.kind === 'focus' ? [e.id] : []));

test('spec walk: numerator -> -b -> + -> sqrt -> radicand, then the denominator, with no mouse', () => {
  const m = modelOf(QUADRATIC);
  const down = press(m, ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowDown']);
  assert.deepEqual(focused(down.effects), ['m1-0', 'm1-0-0', 'm1-0-1', 'm1-0-2', 'm1-0-2-0']);
  assert.deepEqual(down.effects.map((e) => e.kind), ['focus', 'focus', 'focus', 'focus', 'focus']);
  // back out to the numerator and over to the denominator
  const out = press(m, ['ArrowUp', 'ArrowUp', 'ArrowRight'], down.at);
  assert.deepEqual(focused(out.effects), ['m1-0-2', 'm1-0', 'm1-1']);
});

test('Down returns to the child you last visited under that parent', () => {
  const m = modelOf(QUADRATIC);
  // into the numerator, over to the sqrt, back up, then Down again lands on the sqrt, not on -b
  const r = press(m, ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
  assert.equal(r.at, 'm1-0-2');
  // a stale memory entry (an id that is not a child) falls back to the first child
  assert.deepEqual(walk(m, 'm1-0', 'ArrowDown', new Map([['m1-0', 'm9-9']])), { kind: 'focus', id: 'm1-0-0' });
});

test('boundaries announce instead of moving, and identical presses announce every time', () => {
  const m = modelOf(QUADRATIC);
  const none = new Map<string, string>();
  assert.deepEqual(walk(m, 'm1-0-0', 'ArrowLeft', none), { kind: 'announce', text: 'First part.' });
  assert.deepEqual(walk(m, 'm1-0-2', 'ArrowRight', none), { kind: 'announce', text: 'Last part.' });
  assert.deepEqual(walk(m, 'm1-0-1', 'ArrowDown', none), { kind: 'announce', text: 'No smaller parts.' });
  for (const key of ['ArrowUp', 'ArrowLeft', 'ArrowRight', 'End', 'Home'] as const) {
    assert.deepEqual(walk(m, 'm1', key, none), { kind: 'announce', text: 'Already at the whole equation.' }, key);
  }
  // pressing Right twice at the last part gives two announce effects (the runtime re-speaks both)
  const twice = press(m, ['ArrowRight', 'ArrowRight'], 'm1-1');
  assert.deepEqual(twice.effects, [{ kind: 'announce', text: 'Last part.' }, { kind: 'announce', text: 'Last part.' }]);
  assert.equal(twice.at, 'm1-1');
});

test('Home, End and Escape', () => {
  const m = modelOf(QUADRATIC);
  const none = new Map<string, string>();
  assert.deepEqual(walk(m, 'm1-0-2-0', 'Home', none), { kind: 'focus', id: 'm1' });
  assert.deepEqual(walk(m, 'm1-0-0', 'End', none), { kind: 'focus', id: 'm1-0-2' });
  assert.deepEqual(walk(m, 'm1-0-2-0', 'Escape', none), { kind: 'focus', id: 'm1' });
  assert.deepEqual(walk(m, 'm1', 'Escape', none), { kind: 'pass' }, 'Escape at the root is left to the page');
});

test('Enter and Space read the path from the whole equation down to the focused part', () => {
  const m = modelOf(QUADRATIC);
  const none = new Map<string, string>();
  const expected = { kind: 'announce', text: 'Path: fraction, numerator, square root, inside the square root.' };
  assert.deepEqual(walk(m, 'm1-0-2-0', 'Enter', none), expected);
  assert.deepEqual(walk(m, 'm1-0-2-0', ' ', none), expected);
  assert.equal(pathText(m, 'm1'), 'Path: fraction.');
  assert.deepEqual(pathTo(m, 'm1-0-2-0'), ['m1', 'm1-0', 'm1-0-2', 'm1-0-2-0']);
  // an equation root reads as "equation"
  assert.equal(pathText(modelOf('x = 2'), 'm1-2'), 'Path: equation, 2.');
});

test('expandedPath holds the strict ancestors only', () => {
  const m = modelOf(QUADRATIC);
  assert.deepEqual([...expandedPath(m, 'm1-0-2-0')], ['m1', 'm1-0', 'm1-0-2']);
  assert.deepEqual([...expandedPath(m, 'm1')], []);
  assert.deepEqual([...expandedPath(m, 'm1-1')], ['m1']);
});

test('walkKeyOf maps keys and lets modified keys pass through', () => {
  const k = (key: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey', boolean>> = {}) =>
    walkKeyOf({ key, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...mods });
  assert.equal(k('ArrowDown'), 'ArrowDown');
  assert.equal(k(' '), ' ');
  assert.equal(k('Spacebar'), ' ');
  assert.equal(k('Esc'), 'Escape');
  assert.equal(k('Tab'), null);
  assert.equal(k('a'), null);
  assert.equal(k('ArrowDown', { ctrlKey: true }), null);
  assert.equal(k('ArrowRight', { shiftKey: true }), null);
  assert.equal(k('Home', { altKey: true }), null);
});

test('announcer clears, then sets after a delay, so repeats are spoken again', () => {
  const log: string[] = [];
  const queue: Array<() => void> = [];
  const cancelled = new Set<unknown>();
  const say = createAnnouncer(
    (t) => log.push(t),
    (run) => { const h = queue.length; queue.push(() => { if (!cancelled.has(h)) run(); }); return h; },
    (h) => cancelled.add(h),
  );
  // the first message lands before the second press: the region goes '' -> text -> '' -> text
  say('Last part.');
  queue.shift()?.();
  say('Last part.');
  queue.shift()?.();
  assert.deepEqual(log, ['', 'Last part.', '', 'Last part.']);
  // two quick presses: the older pending text is cancelled, only the newest is set
  log.length = 0;
  say('First part.');
  say('Path: fraction.');
  while (queue.length > 0) queue.shift()?.();
  assert.deepEqual(log, ['', '', 'Path: fraction.']);
});

test('the breadcrumb names the same path as the Enter readout, as capitalized words', () => {
  const m = modelOf(QUADRATIC);
  assert.equal(crumbText(m, 'm1'), 'Fraction');
  assert.equal(crumbText(m, 'm1-0-2'), 'Fraction \u203a Numerator \u203a Square root');
  assert.equal(crumbText(m, 'm1-0-2-0'), 'Fraction \u203a Numerator \u203a Square root \u203a Inside the square root');
  // The caption already says "Equation 1": an equation root is not repeated.
  assert.equal(crumbText(modelOf('x = 2'), 'm1-2'), '2');
  assert.equal(crumbText(modelOf('x = 2'), 'm1'), '');
});
