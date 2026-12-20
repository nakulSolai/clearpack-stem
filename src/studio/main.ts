/**
 * ClearPack STEM Studio: one self-contained page (dist/studio/index.html) that turns pasted Markdown + LaTeX into a
 * study pack in the browser. It runs the same pure core as `npm run build` (buildPack -> applyStepEdits ->
 * compilePack), so an unedited download is byte-identical to the built sample packs.
 *
 * Safety: every dynamic node is built with createElement/textContent (warnings contain the author's LaTeX), the
 * preview is a sandboxed srcdoc iframe holding the exact exported bytes, and nothing touches the network: files are
 * read with FileReader, downloads are Blob URLs.
 */
import type { CompileResult, PackDocument, PromptStep, ViewerAssets } from '../core/types.ts';
import { buildPack } from '../core/pack.ts';
import { compilePack } from '../core/compiler.ts';
import { scanPack } from '../core/packScan.ts';
import { STEP_LABEL } from '../core/render.ts';
import { applyStepEdits, checklistText, type StepEdits } from '../core/stepEdits.ts';
import { comparisons, type Comparison } from './compare.ts';
import { baselineSentence, buildMeter, formatBytes, formatPercent, parseBaseline, type BaselineEntry } from './meter.ts';

interface Sample { readonly name: string; readonly label: string; readonly markdown: string }
interface Example { readonly label: string; readonly url: string; readonly bytes: string; readonly measuredOn: string; readonly method: string }
declare const __CP_STUDIO_DATA__: { readonly assets: ViewerAssets; readonly samples: readonly Sample[]; readonly example: Example | null };
const DATA = __CP_STUDIO_DATA__;

/** The only things the Studio says in its live region. One message per action; typing itself says nothing. */
type StudioAnnounce =
  | `Sample loaded: ${string}.` | `File loaded: ${string}.` | `File not loaded: ${string}.`
  | `Study pack downloaded, ${number} kilobytes.` | `Warning: the pack is over the ${number} kilobyte budget.`
  | 'Checklist copied to the clipboard.' | 'Could not copy the checklist in this browser.'
  | `Step added: ${string}.` | `Step removed: ${string}.` | 'Checklist edits undone.';

const MAX_FILE_BYTES = 2_000_000;
const DEBOUNCE_MS = 300;
const BASELINE_KEY = 'cp:studio:baseline';

// ── tiny DOM helpers (text only, never HTML strings) ──
const byId = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className !== undefined) el.className = className;
  return el;
}

let statusTimer = 0;
function announce(text: StudioAnnounce): void {
  const status = byId('status');
  window.clearTimeout(statusTimer);
  status.textContent = '';
  statusTimer = window.setTimeout(() => { status.textContent = text; }, 60);
}

// ── state ──
const edits = { exclude: new Set<string>(), rewrite: new Map<string, string>(), add: [] as string[] };
let doc: PackDocument = buildPack('');
let result: CompileResult = compilePack(doc, DATA.assets);
let stepsKey = '';
let compareKey = '';
let baseline: BaselineEntry | null = null;

const currentEdits = (): StepEdits => ({ exclude: [...edits.exclude], rewrite: [...edits.rewrite], add: edits.add });

// ── pipeline ──
/** Re-analyze the text (after typing, a sample or a file), then refresh everything that depends on it. */
function analyze(): void {
  const editor = byId<HTMLTextAreaElement>('editor');
  doc = buildPack(editor.value);
  byId('editor-count').textContent = `${editor.value.length.toLocaleString('en-US')} characters, ${doc.stats.sentences} sentences, ${doc.math.length} math expressions.`;
  renderStepEditor();
  renderCompare();
  refreshOutput();
}

/** Apply the checklist edits, compile the exact export, and update warnings, meter, preview and download. */
function refreshOutput(): void {
  result = compilePack(applyStepEdits(doc, currentEdits()), DATA.assets);
  renderWarnings();
  renderMeter();
  byId<HTMLIFrameElement>('preview').srcdoc = result.html;
  byId('download').textContent = `Download study pack (${kilobytes(result.size.totalBytes)} KB)`;
  byId('download-name').textContent = result.fileName;
}

const kilobytes = (bytes: number): number => Math.round(bytes / 100) / 10;
/** A step's text inside a sentence-shaped message: its own end punctuation goes, the message adds one. */
const quoted = (text: string): string => text.replace(/[.!?\s]+$/, '');

let timer = 0;
const later = (run: () => void): void => {
  window.clearTimeout(timer);
  timer = window.setTimeout(run, DEBOUNCE_MS);
};

// ── 1. text: samples, files, editor ──
/** Replaces the text and clears checklist edits (they belonged to the old text). Callers post the one message. */
function loadText(text: string): void {
  const editor = byId<HTMLTextAreaElement>('editor');
  editor.value = text;
  edits.exclude.clear();
  edits.rewrite.clear();
  edits.add = [];
  renderAdded();
  analyze();
}

function summary(): string {
  const warnings = result.warnings.filter((w) => w.severity === 'warning').length;
  const steps = doc.prompt.steps.length;
  return `${steps} checklist ${steps === 1 ? 'step' : 'steps'}, ${warnings} ${warnings === 1 ? 'warning' : 'warnings'}`;
}

function renderSamples(): void {
  const box = byId('samples');
  for (const s of DATA.samples) {
    const b = make('button', s.label);
    b.type = 'button';
    b.addEventListener('click', () => {
      loadText(s.markdown);
      announce(`Sample loaded: ${s.label}. ${summary()}.`);
    });
    box.append(b, ' ');
  }
}

function readFile(file: File): void {
  if (!/\.(md|markdown|txt)$/i.test(file.name)) {
    announce(`File not loaded: ${file.name} is not a .md or .txt file.`);
    return;
  }
  if (file.size > MAX_FILE_BYTES) {
    announce(`File not loaded: ${file.name} is larger than 2 MB.`);
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    loadText(typeof reader.result === 'string' ? reader.result : '');
    announce(`File loaded: ${file.name}. ${summary()}.`);
  };
  reader.onerror = () => announce(`File not loaded: ${file.name} could not be read.`);
  reader.readAsText(file);
}

// ── warnings: each links back to its line in the editor ──
function showLine(line: number): void {
  const editor = byId<HTMLTextAreaElement>('editor');
  const lines = editor.value.split('\n');
  const start = lines.slice(0, Math.max(0, line - 1)).reduce((n, l) => n + l.length + 1, 0);
  const end = start + (lines[line - 1]?.length ?? 0);
  editor.focus();
  editor.setSelectionRange(start, end);
  const lineHeight = parseFloat(getComputedStyle(editor).lineHeight) || 24;
  editor.scrollTop = Math.max(0, (line - 3) * lineHeight);
}

function renderWarnings(): void {
  const list = byId('warnings');
  const shown = result.warnings.filter((w) => w.severity === 'warning');
  list.replaceChildren(...shown.map((w) => {
    const li = make('li');
    li.append(make('span', w.line === null ? w.message : `Line ${w.line}: ${w.message}`));
    if (w.line !== null) {
      const line = w.line;
      const b = make('button', 'Show in editor');
      b.type = 'button';
      b.setAttribute('aria-label', `Show line ${line} in the editor`);
      b.addEventListener('click', () => showLine(line));
      li.append(' ', b);
    }
    return li;
  }));
  byId('warn-none').hidden = shown.length > 0;
}

// ── 2. editable checklist ──
const prefixes = (st: PromptStep): string => st.categories.filter((c) => c !== 'deadline').map((c) => STEP_LABEL[c]).join(' ');

/** Rebuilt only when the found steps change, so typing in a step's box never loses focus. */
function renderStepEditor(): void {
  const key = JSON.stringify(doc.prompt.steps.map((st) => [st.text, st.categories, st.when]));
  if (key === stepsKey) return;
  stepsKey = key;
  const list = byId('step-editor');
  list.replaceChildren(...doc.prompt.steps.map((st, i) => {
    const n = i + 1;
    const li = make('li');
    li.classList.toggle('excluded', edits.exclude.has(st.text));
    const keep = make('input');
    keep.type = 'checkbox';
    keep.id = `keep-${n}`;
    keep.checked = !edits.exclude.has(st.text);
    keep.addEventListener('change', () => {
      if (keep.checked) edits.exclude.delete(st.text); else edits.exclude.add(st.text);
      li.classList.toggle('excluded', !keep.checked);
      refreshOutput();
    });
    const keepLabel = make('label', `Keep step ${n}`);
    keepLabel.htmlFor = keep.id;
    const head = make('div', undefined, 'step-head');
    head.append(keep, keepLabel);
    if (prefixes(st) !== '') head.append(make('span', prefixes(st), 'kinds'));
    if (st.categories.includes('deadline') && st.when !== null) head.append(make('span', `${STEP_LABEL.deadline} ${st.when}`, 'kinds'));
    const wordingLabel = make('label', `Wording of step ${n}`, 'sr-only');
    wordingLabel.htmlFor = `wording-${n}`;
    const wording = make('textarea');
    wording.id = `wording-${n}`;
    wording.rows = 2;
    wording.maxLength = 300;
    wording.value = edits.rewrite.get(st.text) ?? st.text;
    wording.addEventListener('input', () => {
      if (wording.value.trim() === '' || wording.value === st.text) edits.rewrite.delete(st.text);
      else edits.rewrite.set(st.text, wording.value);
      later(refreshOutput);
    });
    li.append(head, wordingLabel, wording);
    return li;
  }));
  byId('steps-none').hidden = doc.prompt.steps.length > 0;
}

function renderAdded(): void {
  byId('added-steps').replaceChildren(...edits.add.map((text, i) => {
    const li = make('li');
    const remove = make('button', 'Remove');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove step: ${text}`);
    remove.addEventListener('click', () => {
      edits.add = edits.add.filter((_, j) => j !== i);
      renderAdded();
      refreshOutput();
      byId('new-step').focus();
      announce(`Step removed: ${quoted(text)}.`);
    });
    li.append(make('span', `${STEP_LABEL.action} ${text}`), ' ', remove);
    return li;
  }));
}

function addStep(): void {
  const input = byId<HTMLInputElement>('new-step');
  const text = input.value.replace(/\s+/g, ' ').trim();
  if (text === '') return;
  edits.add = [...edits.add, text];
  input.value = '';
  renderAdded();
  refreshOutput();
  announce(`Step added: ${quoted(text)}.`);
}

async function copyChecklist(): Promise<void> {
  const text = checklistText(applyStepEdits(doc, currentEdits()));
  try {
    await navigator.clipboard.writeText(text);
    announce('Checklist copied to the clipboard.');
    return;
  } catch {
    // file:// in some browsers, or permission refused: fall back to a selection copy.
  }
  const area = make('textarea');
  area.value = text;
  area.className = 'sr-only';
  document.body.append(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  announce(ok ? 'Checklist copied to the clipboard.' : 'Could not copy the checklist in this browser.');
}

// ── 3. before and after ──
function renderCompare(): void {
  const list = comparisons(doc.math);
  byId('compare-none').hidden = list.length > 0;
  byId('compare').hidden = list.length === 0;
  const select = byId<HTMLSelectElement>('compare-eq');
  const key = JSON.stringify(list.map((c) => c.source));
  if (key !== compareKey) {
    compareKey = key;
    const keep = Math.min(select.selectedIndex < 0 ? 0 : select.selectedIndex, Math.max(0, list.length - 1));
    select.replaceChildren(...list.map((c, i) => {
      const o = make('option', `${c.label}: ${c.source.length > 60 ? `${c.source.slice(0, 59)}…` : c.source}`);
      o.value = String(i);
      return o;
    }));
    select.selectedIndex = list.length > 0 ? keep : -1;
  }
  showComparison(list[select.selectedIndex] ?? null);
}

function showComparison(c: Comparison | null): void {
  byId('compare-before').textContent = c?.before ?? '';
  byId('compare-after').textContent = c ? (c.explorable ? c.after : 'This equation could not be read, so the pack shows the typed LaTeX with a plain-language warning instead.') : '';
  byId('compare-parts').textContent = c?.explorable ? `${c.parts} parts you can step through with the arrow keys, one at a time, with the part's role spoken (numerator, exponent, inside the root).` : '';
  byId('compare-source').textContent = c?.source ?? '';
}

// ── 4. size ──
function renderMeter(): void {
  const m = buildMeter(result, scanPack(result.html), baseline);
  byId('meter-rows').replaceChildren(...m.parts.map((p) => {
    const tr = make('tr');
    const th = make('th', p.name);
    th.scope = 'row';
    const pct = make('td');
    const bar = make('span', undefined, 'bar');
    bar.setAttribute('aria-hidden', 'true');
    const fill = make('span');
    fill.style.width = `${Math.min(100, p.pctOfTarget)}%`;
    bar.append(fill);
    pct.append(bar, make('span', formatPercent(p.pctOfTarget)));
    tr.append(th, make('td', formatBytes(p.bytes)), pct);
    return tr;
  }));
  byId('meter-total').textContent = formatBytes(m.packBytes);
  byId('meter-total-pct').textContent = formatPercent((m.packBytes / m.targetBytes) * 100);
  byId('meter-input').textContent = `Your text is ${formatBytes(m.inputBytes)}. The hard cap for a pack is ${formatBytes(m.hardCapBytes)}.`;
  byId('static-check').textContent = `Static check: ${m.staticCheck.externalRefs} external ${m.staticCheck.externalRefs === 1 ? 'reference' : 'references'}.`;
  byId('baseline-result').textContent = baselineSentence(m) ?? 'Enter all four fields to compare.';
}

function readBaseline(): void {
  byId('baseline-example').hidden = true;
  const value = (id: string): string => byId<HTMLInputElement>(id).value;
  const fields = { label: value('bl-label'), bytes: value('bl-bytes'), measuredOn: value('bl-date'), method: value('bl-method') };
  baseline = parseBaseline(fields);
  try {
    localStorage.setItem(BASELINE_KEY, JSON.stringify(fields));
  } catch {
    // Saving is a convenience only.
  }
  renderMeter();
}

/** The author's measured page, prefilled and labelled as an example the visitor can edit or clear. */
function showExample(): void {
  const ex = DATA.example;
  if (!ex) return;
  const set = (id: string, v: string): void => { byId<HTMLInputElement>(id).value = v; };
  set('bl-label', ex.label);
  set('bl-bytes', ex.bytes);
  set('bl-date', ex.measuredOn);
  set('bl-method', ex.method);
  const note = byId('baseline-example');
  note.textContent = `Example baseline — edit or clear. Measured by the author: ${ex.url}`;
  note.hidden = false;
  byId<HTMLDetailsElement>('baseline').open = true;
  baseline = parseBaseline({ label: ex.label, bytes: ex.bytes, measuredOn: ex.measuredOn, method: ex.method });
}

function restoreBaseline(): void {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(BASELINE_KEY) ?? 'null');
    if (raw === null || typeof raw !== 'object') return showExample();
    const r = raw as Record<string, unknown>;
    const set = (id: string, v: unknown): void => { if (typeof v === 'string') byId<HTMLInputElement>(id).value = v.slice(0, 200); };
    set('bl-label', r.label);
    set('bl-bytes', r.bytes);
    set('bl-date', r.measuredOn);
    set('bl-method', r.method);
    baseline = parseBaseline({ label: byId<HTMLInputElement>('bl-label').value, bytes: byId<HTMLInputElement>('bl-bytes').value,
      measuredOn: byId<HTMLInputElement>('bl-date').value, method: byId<HTMLInputElement>('bl-method').value });
  } catch {
    baseline = null;
    showExample();
  }
}

// ── 5. download ──
function download(): void {
  const url = URL.createObjectURL(new Blob([result.html], { type: 'text/html;charset=utf-8' }));
  const a = make('a');
  a.href = url;
  a.download = result.fileName;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  announce(result.size.status === 'ok'
    ? `Study pack downloaded, ${kilobytes(result.size.totalBytes)} kilobytes.`
    : `Warning: the pack is over the ${Math.round(result.size.budget.totalTarget / 1000)} kilobyte budget.`);
}

// ── wiring ──
function start(): void {
  renderSamples();
  const editor = byId<HTMLTextAreaElement>('editor');
  editor.addEventListener('input', () => later(analyze));

  const file = byId<HTMLInputElement>('file');
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    if (f) readFile(f);
    file.value = '';
  });
  const drop = byId('drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    const f = e.dataTransfer?.files[0];
    if (f) readFile(f);
  });

  byId('add-step').addEventListener('click', addStep);
  byId('new-step').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addStep(); } });
  byId('copy-steps').addEventListener('click', () => { void copyChecklist(); });
  byId('reset-steps').addEventListener('click', () => {
    edits.exclude.clear();
    edits.rewrite.clear();
    edits.add = [];
    stepsKey = '';
    renderAdded();
    renderStepEditor();
    refreshOutput();
    announce('Checklist edits undone.');
  });
  byId('compare-eq').addEventListener('change', () => renderCompare());
  for (const id of ['bl-label', 'bl-bytes', 'bl-date', 'bl-method']) byId(id).addEventListener('input', readBaseline);
  byId('download').addEventListener('click', download);

  restoreBaseline();
  const first = DATA.samples[0];
  editor.value = first ? first.markdown : '';
  analyze();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
