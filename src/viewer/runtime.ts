/**
 * The pack's only script (inlined in <head>, pinned by a CSP hash). It runs before <body> is parsed:
 * marking <html data-cp-js="ready"> right away lets the CSS collapse tree groups before first paint,
 * and every listener is delegated from `document`, so nothing waits for DOMContentLoaded.
 *
 * MathTree: roving tabindex over role="treeitem" (one tab stop per equation), keys handled by walker.ts,
 * the aria-hidden MathML element with data-cp-n="<focused id>" highlighted in sync, and boundary or
 * Path messages posted to #cp-live (clear, then set, so a repeated message is spoken again).
 */
import { createAnnouncer, expandedPath, walk, walkKeyOf, type WalkModel } from './walker.ts';

const doc = document;
doc.documentElement.setAttribute('data-cp-js', 'ready');

const TREEITEM = '[role="treeitem"]';
const HIGHLIGHT = 'cp-hl';
const memory = new Map<string, string>();

const announce = createAnnouncer(
  (text) => {
    const live = doc.getElementById('cp-live');
    if (live) live.textContent = text;
  },
  (run, ms) => window.setTimeout(run, ms),
  (handle) => window.clearTimeout(handle as number),
);

const asItem = (el: unknown): HTMLElement | null =>
  el instanceof HTMLElement && el.getAttribute('role') === 'treeitem' ? el : null;

/** The child treeitems listed in an item's own group. */
function childItems(item: Element): HTMLElement[] {
  const group = item.querySelector(':scope > [role="group"]');
  return group ? Array.from(group.children).flatMap((c) => asItem(c) ?? []) : [];
}

/** A WalkModel read straight from the rendered outline of one tree. */
function modelOf(tree: Element): WalkModel {
  const find = (id: string): HTMLElement | null => {
    const el = doc.getElementById(id);
    return el && tree.contains(el) ? asItem(el) : null;
  };
  return {
    root: asItem(tree.querySelector(`:scope > ${TREEITEM}`))?.id ?? '',
    parent: (id) => asItem(find(id)?.parentElement?.closest(TREEITEM))?.id ?? null,
    children: (id) => {
      const item = find(id);
      return item ? childItems(item).map((c) => c.id) : [];
    },
    part: (id) => find(id)?.getAttribute('data-cp-p') ?? '',
  };
}

/** Expands the focused item's ancestors (so it is visible) and highlights what it draws in the MathML. */
function sync(tree: Element, model: WalkModel, id: string): void {
  const open = expandedPath(model, id);
  tree.querySelectorAll('[aria-expanded]').forEach((el) => el.setAttribute('aria-expanded', String(open.has(el.id))));
  const eq = tree.closest('.cp-eq');
  eq?.querySelectorAll(`.${HIGHLIGHT}`).forEach((el) => el.classList.remove(HIGHLIGHT));
  eq?.querySelector(`[data-cp-n="${id}"]`)?.classList.add(HIGHLIGHT);
}

/** Roving tabindex: the focused item is the tree's only tab stop. */
function rove(tree: Element, to: HTMLElement): void {
  tree.querySelectorAll(`${TREEITEM}[tabindex="0"]`).forEach((el) => {
    if (el !== to) el.setAttribute('tabindex', '-1');
  });
  to.setAttribute('tabindex', '0');
}

/** Moves real DOM focus to `id`: expand first (a collapsed item is display:none and cannot take focus). */
function moveTo(tree: Element, model: WalkModel, id: string): void {
  const to = asItem(doc.getElementById(id));
  if (!to || !tree.contains(to)) return;
  const parent = model.parent(id);
  if (parent !== null) memory.set(parent, id);
  sync(tree, model, id);
  rove(tree, to);
  to.focus();
}

doc.addEventListener('keydown', (e) => {
  const item = asItem(e.target);
  const tree = item?.closest('[role="tree"]');
  const key = walkKeyOf(e);
  if (!item || !tree || key === null) return;
  const model = modelOf(tree);
  const effect = walk(model, item.id, key, memory);
  if (effect.kind === 'pass') return;
  e.preventDefault();
  if (effect.kind === 'focus') moveTo(tree, model, effect.id);
  else announce(effect.text);
});

// Tab into a tree, or click an item: keep the roving stop and the highlight on whatever has focus.
doc.addEventListener('focusin', (e) => {
  const item = asItem(e.target);
  const tree = item?.closest('[role="tree"]');
  if (!item || !tree) return;
  rove(tree, item);
  sync(tree, modelOf(tree), item.id);
});

// Leaving a tree clears its highlight; the roving stop stays, so Tab returns to the same part.
doc.addEventListener('focusout', (e) => {
  const tree = asItem(e.target)?.closest('[role="tree"]');
  const next = e.relatedTarget instanceof Node ? e.relatedTarget : null;
  if (!tree || (next && tree.contains(next))) return;
  tree.closest('.cp-eq')?.querySelectorAll(`.${HIGHLIGHT}`).forEach((el) => el.classList.remove(HIGHLIGHT));
});

// Clicking part of a drawn equation focuses the matching tree item (pointer users get the same explorer).
doc.addEventListener('click', (e) => {
  const target = e.target instanceof Element ? e.target : null;
  const drawn = target?.closest('[data-cp-n]');
  const tree = drawn?.closest('.cp-eq')?.querySelector('[role="tree"]');
  const id = drawn?.getAttribute('data-cp-n');
  if (tree && id) moveTo(tree, modelOf(tree), id);
});
