/**
 * The pack's only script (inlined in <head>, pinned by a CSP hash). It runs before <body> is parsed:
 * it marks <html data-cp-js="ready"> and applies the saved reading settings right away (no flash of the
 * wrong theme or size), and every listener is delegated from `document`, so nothing waits for the DOM
 * except restoring control values and checklist progress.
 *
 * Speech rule (dom.ts): one utterance from the app per keypress. A key either moves focus (the screen reader
 * speaks the focused name) or posts one message to #cp-live. Checkbox toggles post nothing: the progress line
 * is visible text. Read-aloud (Web Speech, off by default) speaks the same single message.
 *
 * MathTree: roving tabindex over role="treeitem" (one tab stop per equation), keys handled by walker.ts, the
 * aria-hidden MathML element with data-cp-n="<focused id>" highlighted in sync, and the breadcrumb filled in.
 */
import type { AnnounceText, SettingName, StepsKey, StorageLike, StoredSettings, StoredSteps } from '../core/dom.ts';
import { DEFAULT_SETTINGS } from '../core/dom.ts';
import type { PromptStepId } from '../core/types.ts';
import { clampStep, createStore, parseSettings, parseSteps, withSetting } from './state.ts';
import { createAnnouncer, crumbText, expandedPath, walk, walkKeyOf, type WalkModel } from './walker.ts';

const doc = document;
const root = doc.documentElement;
root.setAttribute('data-cp-js', 'ready');

// ── saved settings, applied before first paint ──
let storage: StorageLike = null;
try {
  storage = window.localStorage;
} catch {
  // A sandboxed preview or a locked-down browser: the page works, nothing is saved.
}
const store = createStore(storage);
const SETTINGS_KEY = 'cp:settings';
let settings: StoredSettings = parseSettings(store.get(SETTINGS_KEY));

function applySettings(): void {
  root.setAttribute('data-cp-theme', settings.theme);
  root.setAttribute('data-cp-size', settings.size);
  root.setAttribute('data-cp-lh', settings.lh);
  root.setAttribute('data-cp-motion', settings.motion);
  root.toggleAttribute('data-cp-spot', settings.spot);
}
applySettings();

/** Each settings control shows the current value. */
function showSettings(): void {
  doc.querySelectorAll('[data-cp-set]').forEach((el) => {
    const value = settings[el.getAttribute('data-cp-set') as SettingName];
    if (el instanceof HTMLInputElement) el.checked = value === true;
    else if (el instanceof HTMLSelectElement) el.value = String(value);
  });
}

// ── speech: the polite live region, plus the browser's voice only when read-aloud is on ──
const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;

function speak(text: string): void {
  if (!settings.speech || !synth || text === '') return;
  synth.cancel();
  synth.speak(new SpeechSynthesisUtterance(text));
}

const announce = createAnnouncer(
  (text) => {
    const live = doc.getElementById('cp-live');
    if (live) live.textContent = text;
  },
  (run, ms) => window.setTimeout(run, ms),
  (handle) => window.clearTimeout(handle as number),
);

function say(text: AnnounceText): void {
  announce(text);
  speak(text);
}

// ── MathTree ──
const TREEITEM = '[role="treeitem"]';
const HIGHLIGHT = 'cp-hl';
const memory = new Map<string, string>();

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

/**
 * Expands the focused item's ancestors (so it is visible), highlights what it draws in the MathML, marks the
 * equation for Spotlight Mode (CSS dims the rest only when that setting is on) and fills in the breadcrumb.
 */
function sync(tree: Element, model: WalkModel, id: string): void {
  const open = expandedPath(model, id);
  tree.querySelectorAll('[aria-expanded]').forEach((el) => el.setAttribute('aria-expanded', String(open.has(el.id))));
  const eq = tree.closest('.cp-eq');
  if (!eq) return;
  eq.querySelectorAll(`.${HIGHLIGHT}`).forEach((el) => el.classList.remove(HIGHLIGHT));
  eq.querySelector(`[data-cp-n="${id}"]`)?.classList.add(HIGHLIGHT);
  eq.classList.add('cp-spot');
  const crumb = eq.querySelector('.cp-crumb');
  const path = crumbText(model, id);
  if (crumb) crumb.textContent = path === '' ? '' : ` \u203a ${path}`;
}

/** Leaving an equation clears its highlight, spotlight and breadcrumb. */
function unsync(eq: Element | null): void {
  if (!eq) return;
  eq.querySelectorAll(`.${HIGHLIGHT}`).forEach((el) => el.classList.remove(HIGHLIGHT));
  eq.classList.remove('cp-spot');
  const crumb = eq.querySelector('.cp-crumb');
  if (crumb) crumb.textContent = '';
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

// ── jargon disclosures: one open at a time ──
let openTerm: HTMLElement | null = null;

function setTerm(button: HTMLElement, open: boolean): void {
  const def = doc.getElementById(button.getAttribute('aria-controls') ?? '');
  button.setAttribute('aria-expanded', String(open));
  if (def) def.hidden = !open;
  openTerm = open ? button : null;
  if (open && def) speak(def.textContent ?? '');
}

// ── checklist: saved progress and One step at a time ──
let steps: StoredSteps = parseSteps(null);

const stepRows = (): HTMLElement[] => Array.from(doc.querySelectorAll<HTMLElement>('.cp-steps > li'));
const checkbox = (li: Element): HTMLInputElement | null => li.querySelector('input');

function stepsKey(): StepsKey | null {
  const pack = doc.getElementById('cp-steps')?.getAttribute('data-cp-pack');
  return pack ? `cp:${pack}:steps` : null;
}

/** Saves progress; the first failure reveals the storage note (once: it then stays visible). */
function saveSteps(): void {
  const key = stepsKey();
  if (key && !store.set(key, JSON.stringify(steps))) {
    const note = doc.getElementById('cp-store-note');
    if (note) note.hidden = false;
  }
}

/** Progress line, one-step toggle state, the current row, and Prev/Next at the ends (aria-disabled, still focusable). */
function showSteps(): void {
  const rows = stepRows();
  const cur = clampStep(steps.current, rows.length);
  const progress = doc.getElementById('cp-steps-progress');
  if (progress) progress.textContent = `${rows.filter((li) => checkbox(li)?.checked).length} of ${rows.length} steps done.`;
  root.toggleAttribute('data-cp-onestep', steps.oneStep);
  doc.querySelector('[data-cp-act="one-step"]')?.setAttribute('aria-pressed', String(steps.oneStep));
  rows.forEach((li, i) => {
    const on = steps.oneStep && i === cur;
    li.classList.toggle('cp-cur', on);
    if (on) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
  doc.querySelector('[data-cp-act="step-prev"]')?.setAttribute('aria-disabled', String(cur <= 0));
  doc.querySelector('[data-cp-act="step-next"]')?.setAttribute('aria-disabled', String(cur >= rows.length - 1));
}

function sayStep(): void {
  const rows = stepRows();
  const i = clampStep(steps.current, rows.length);
  const row = rows[i];
  if (row) say(`Step ${i + 1} of ${rows.length}. ${row.querySelector('label')?.textContent ?? ''}`);
}

/** Prev/Next keep focus on the button: the new step is one message, an end is "First step." or "Last step.". */
function moveStep(by: number): void {
  if (!steps.oneStep) return;
  const rows = stepRows();
  const next = clampStep(steps.current, rows.length) + by;
  if (next < 0) return say('First step.');
  if (next >= rows.length) return say('Last step.');
  steps = { ...steps, current: next };
  showSteps();
  saveSteps();
  sayStep();
}

function init(): void {
  showSettings();
  const key = stepsKey();
  if (key) {
    steps = parseSteps(store.get(key));
    const done = new Set<string>(steps.done);
    stepRows().forEach((li) => {
      const box = checkbox(li);
      if (box) box.checked = done.has(li.id);
    });
  }
  showSteps();
}
if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
else init();

// ── events (all delegated) ──
doc.addEventListener('keydown', (e) => {
  const item = asItem(e.target);
  const tree = item?.closest('[role="tree"]');
  const key = walkKeyOf(e);
  if (item && tree && key !== null) {
    const model = modelOf(tree);
    const effect = walk(model, item.id, key, memory);
    if (effect.kind !== 'pass') {
      e.preventDefault();
      if (effect.kind === 'focus') moveTo(tree, model, effect.id);
      else say(effect.text);
      return;
    }
  }
  // Escape closes the open definition and returns focus to its button.
  if (e.key === 'Escape' && openTerm) {
    const button = openTerm;
    setTerm(button, false);
    button.focus();
    e.preventDefault();
  }
});

// Tab into a tree, or click an item: keep the roving stop, highlight and breadcrumb on whatever has focus.
doc.addEventListener('focusin', (e) => {
  const item = asItem(e.target);
  const tree = item?.closest('[role="tree"]');
  if (!item || !tree) return;
  rove(tree, item);
  sync(tree, modelOf(tree), item.id);
  speak(doc.getElementById(`${item.id}-l`)?.textContent ?? '');
});

// Leaving a tree clears it; the roving stop stays, so Tab returns to the same part.
doc.addEventListener('focusout', (e) => {
  const tree = asItem(e.target)?.closest('[role="tree"]');
  const next = e.relatedTarget instanceof Node ? e.relatedTarget : null;
  if (!tree || (next && tree.contains(next))) return;
  unsync(tree.closest('.cp-eq'));
});

doc.addEventListener('change', (e) => {
  const t = e.target;
  if (!(t instanceof HTMLInputElement) && !(t instanceof HTMLSelectElement)) return;
  const name = t.getAttribute('data-cp-set');
  if (name) {
    settings = withSetting(settings, name, t instanceof HTMLInputElement ? t.checked : t.value);
    applySettings();
    store.set(SETTINGS_KEY, JSON.stringify(settings));
    if (!settings.speech) synth?.cancel();
  } else if (t.getAttribute('data-cp-act') === 'step-check') {
    steps = { ...steps, done: stepRows().filter((li) => checkbox(li)?.checked).map((li) => li.id as PromptStepId) };
    showSteps();
    saveSteps();
  }
});

let jumped: Element | null = null;

doc.addEventListener('click', (e) => {
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;

  // Clicking part of a drawn equation focuses the matching tree item (pointer users get the same explorer).
  const drawn = target.closest('[data-cp-n]');
  const tree = drawn?.closest('.cp-eq')?.querySelector('[role="tree"]');
  const id = drawn?.getAttribute('data-cp-n');
  if (tree && id) return moveTo(tree, modelOf(tree), id);

  const control = target.closest('[data-cp-act]');
  const act = control?.getAttribute('data-cp-act');
  if (control instanceof HTMLElement && act) {
    if (act === 'term') {
      if (openTerm && openTerm !== control) setTerm(openTerm, false);
      setTerm(control, control.getAttribute('aria-expanded') !== 'true');
    } else if (act === 'one-step') {
      steps = { ...steps, oneStep: !steps.oneStep };
      showSteps();
      saveSteps();
      if (steps.oneStep) sayStep();
    } else if (act === 'step-prev' || act === 'step-next') {
      moveStep(act === 'step-next' ? 1 : -1);
    } else if (act === 'settings-reset') {
      settings = DEFAULT_SETTINGS;
      applySettings();
      showSettings();
      store.set(SETTINGS_KEY, JSON.stringify(settings));
      synth?.cancel();
    }
    return;
  }

  // Inside the Studio's srcdoc preview a #fragment would navigate the frame away, so jump in place instead.
  // Downloaded packs (file://, http) keep plain links and zero-script :target highlighting.
  if (location.protocol !== 'about:') return;
  const link = target.closest('a[href^="#"]');
  const to = link ? doc.getElementById((link.getAttribute('href') ?? '').slice(1)) : null;
  if (!to) return;
  e.preventDefault();
  jumped?.classList.remove(HIGHLIGHT);
  if (to.matches('.cp-s, .cp-steps > li')) {
    to.classList.add(HIGHLIGHT);
    jumped = to;
  }
  if (!to.hasAttribute('tabindex')) to.setAttribute('tabindex', '-1');
  to.focus();
});
