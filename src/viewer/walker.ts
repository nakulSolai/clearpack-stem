/**
 * MathTree keyboard model: pure functions, no DOM, so every key rule is unit-tested in Node.
 * runtime.ts builds a WalkModel from the rendered role="tree" and applies the returned effects.
 *
 * Speech rule (dom.ts): a keypress either MOVES FOCUS (the screen reader speaks the focused item's
 * name) or posts ONE AnnounceText to #cp-live. Never both.
 */
import type { AnnounceText } from '../core/dom.ts';

export type WalkKey = 'ArrowDown' | 'ArrowUp' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End' | 'Enter' | ' ' | 'Escape';

/** The tree as the walker sees it. Ids are treeitem ids; part() is the short word used by the Path readout. */
export interface WalkModel {
  readonly root: string;
  parent(id: string): string | null;
  children(id: string): readonly string[];
  part(id: string): string;
}

export type WalkEffect =
  | { readonly kind: 'focus'; readonly id: string }
  | { readonly kind: 'announce'; readonly text: AnnounceText }
  | { readonly kind: 'pass' };

const AT_ROOT: AnnounceText = 'Already at the whole equation.';
const PASS: WalkEffect = { kind: 'pass' };
const focus = (id: string): WalkEffect => ({ kind: 'focus', id });
const announce = (text: AnnounceText): WalkEffect => ({ kind: 'announce', text });

/** Longest ancestor chain we follow; real trees are capped at depth 40 by the parser. */
const MAX_DEPTH = 64;

const KEYS: ReadonlyMap<string, WalkKey> = new Map<string, WalkKey>([
  ['ArrowDown', 'ArrowDown'], ['ArrowUp', 'ArrowUp'], ['ArrowLeft', 'ArrowLeft'], ['ArrowRight', 'ArrowRight'],
  ['Home', 'Home'], ['End', 'End'], ['Enter', 'Enter'], [' ', ' '], ['Spacebar', ' '], ['Escape', 'Escape'], ['Esc', 'Escape'],
]);

/** The walker key for a keyboard event, or null when the walker must not handle it (modifiers pass through). */
export function walkKeyOf(e: { readonly key: string; readonly ctrlKey: boolean; readonly altKey: boolean; readonly metaKey: boolean; readonly shiftKey: boolean }): WalkKey | null {
  if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return null;
  return KEYS.get(e.key) ?? null;
}

/** Root-first chain of ids from the root down to `id` (inclusive). */
export function pathTo(m: WalkModel, id: string): readonly string[] {
  const chain: string[] = [];
  for (let cur: string | null = id, n = 0; cur !== null && n < MAX_DEPTH; cur = m.parent(cur), n++) chain.push(cur);
  return chain.reverse();
}

/** "Path: fraction, numerator, square root." for the Enter/Space readout. */
export function pathText(m: WalkModel, id: string): AnnounceText {
  const words = pathTo(m, id).map((x) => m.part(x).trim()).filter((w) => w !== '');
  return `Path: ${words.length > 0 ? words.join(', ') : 'whole equation'}.`;
}

/**
 * "Fraction › Numerator › Square root": the breadcrumb shown after "Equation 1" while a part has focus. The caption
 * already says "Equation", so a root that is an equation is not named again ('' when that root itself has focus).
 */
export function crumbText(m: WalkModel, id: string): string {
  return pathTo(m, id).filter((x, i) => i > 0 || m.part(x).trim() !== 'equation').map((x) => m.part(x).trim()).filter((w) => w !== '')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' \u203a ');
}

/**
 * One key on the focused item `current`. `memory` maps a parent id to the child last visited under it,
 * so Down returns where you left off.
 */
export function walk(m: WalkModel, current: string, key: WalkKey, memory: ReadonlyMap<string, string>): WalkEffect {
  const parent = m.parent(current);
  switch (key) {
    case 'ArrowDown': {
      const kids = m.children(current);
      const first = kids[0];
      if (first === undefined) return announce('No smaller parts.');
      const remembered = memory.get(current);
      return focus(remembered !== undefined && kids.includes(remembered) ? remembered : first);
    }
    case 'ArrowUp':
      return parent === null ? announce(AT_ROOT) : focus(parent);
    case 'ArrowLeft':
    case 'ArrowRight':
    case 'End': {
      if (parent === null) return announce(AT_ROOT);
      const sibs = m.children(parent);
      const i = sibs.indexOf(current);
      if (key === 'ArrowLeft') {
        const prev = sibs[i - 1];
        return i <= 0 || prev === undefined ? announce('First part.') : focus(prev);
      }
      const last = sibs.length - 1;
      const target = sibs[key === 'End' ? last : i + 1];
      return i >= last || target === undefined ? announce('Last part.') : focus(target);
    }
    case 'Home':
      return current === m.root ? announce(AT_ROOT) : focus(m.root);
    case 'Enter':
    case ' ':
      return announce(pathText(m, current));
    case 'Escape':
      return current === m.root ? PASS : focus(m.root);
  }
}

/**
 * Items shown expanded while `focused` has focus: its strict ancestors. The focused item itself stays
 * collapsed (aria-expanded="false" tells a screen reader there are smaller parts to go into).
 */
export function expandedPath(m: WalkModel, focused: string): ReadonlySet<string> {
  return new Set(pathTo(m, focused).slice(0, -1));
}

/** Memory after visiting `id`: its parent now remembers it. Pure; runtime.ts keeps the live Map. */
export function withVisit(m: WalkModel, memory: ReadonlyMap<string, string>, id: string): ReadonlyMap<string, string> {
  const parent = m.parent(id);
  if (parent === null) return memory;
  const next = new Map(memory);
  next.set(parent, id);
  return next;
}

export type Schedule = (run: () => void, ms: number) => unknown;
export type Cancel = (handle: unknown) => void;

/**
 * Polite live-region announcer. It clears the region, then sets the text after `delayMs`, so a repeated
 * message ("Last part." twice) is spoken again: screen readers ignore a region whose text did not change.
 * A newer message cancels a pending older one, so only the latest is spoken.
 */
export function createAnnouncer(setText: (text: string) => void, schedule: Schedule, cancel: Cancel, delayMs = 60): (text: string) => void {
  let pending: unknown = null;
  return (text) => {
    if (pending !== null) cancel(pending);
    setText('');
    pending = schedule(() => {
      pending = null;
      setText(text);
    }, delayMs);
  };
}
