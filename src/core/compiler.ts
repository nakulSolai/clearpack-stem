/**
 * Compiles a PackDocument into one self-contained, offline HTML study pack.
 * Pure and synchronous; never throws. An internal error yields the emergency pack:
 * the same shell with the escaped raw text in a <pre>.
 */
import type {
  BudgetPart, ByteBudget, CardPart, CompileOptions, CompileResult, InlineRun, PackDocument, PackOptions, PackWarning, Sentence,
  SizeStatus, ViewerAssets, WarningCode,
} from './types.ts';
import { escapeHtml, normalizeSource, slugify, utf8ByteLength } from './text.ts';
import { buildPack, cleanLabel } from './pack.ts';
import { renderMain } from './render.ts';

export const DEFAULT_BUDGET: ByteBudget = { totalTarget: 100_000, totalHardCap: 200_000, js: 10_000, css: 8_000, shell: 3_000 };

const LANG_RE = /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/;
// Hashes go straight into the CSP, so anything but base64 (e.g. "'unsafe-inline'") is refused.
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const DEFAULT_TITLE = 'Study Pack';
const DEFAULT_FOOTER = 'Made with ClearPack STEM. Works offline.';
const DEFAULT_MAX_CHARS = 200_000;
const MAX_LABEL = 200;
/** SHA-256 of "", so the last-resort pack keeps the one-script, one-style shell with valid CSP hashes. */
const EMPTY_SHA256 = '47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=';
const EMPTY_ASSETS: ViewerAssets = { js: '', css: '', jsSha256: EMPTY_SHA256, cssSha256: EMPTY_SHA256, buildId: 'none' };

type Builder = (markdown: string, options?: PackOptions) => PackDocument;

const select = (name: string, label: string, options: readonly (readonly [string, string])[]): string =>
  `<label>${label} <select data-cp-set="${name}">${options.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>`;
const pct = (v: string): readonly [string, string] => [v, `${v}%`];

/**
 * Reading settings (static markup, the same in every pack; runtime.ts restores and saves the values). A collapsed
 * <details> keeps the page one clean reading column. Read-aloud is off by default and says why screen reader users
 * should leave it off.
 */
export const SETTINGS_HTML = '<header class="cp-top"><details class="cp-set" id="cp-set"><summary>Reading settings</summary><div class="cp-setg">'
  + select('theme', 'Theme', [['system', 'Match system'], ['light', 'Light'], ['dark', 'Dark'], ['contrast', 'High contrast']])
  + select('size', 'Text size', ['100', '125', '150', '200'].map(pct))
  + select('lh', 'Line spacing', [['1.5', '1.5'], ['1.8', '1.8'], ['2', '2']])
  + select('motion', 'Motion', [['system', 'Match system'], ['reduce', 'Reduce']])
  + '<label><input type="checkbox" data-cp-set="spot"> Spotlight the math part in focus</label>'
  + '<label><input type="checkbox" data-cp-set="speech" aria-describedby="cp-speech-note"> Read aloud (browser voice)</label>'
  + '<p id="cp-speech-note" class="cp-help">Using a screen reader? Leave read-aloud off, or you will hear everything twice.</p>'
  + '<button type="button" data-cp-act="settings-reset">Reset settings</button></div></details></header>';

const isString = (v: unknown): v is string => typeof v === 'string';

function warning(code: WarningCode, message: string): PackWarning {
  return { code, severity: 'warning', message, span: null, line: null, mathId: null };
}

/** Builds the page and its size accounting. Throws on unsafe assets; callers fall back. */
function assemble(
  rawTitle: string, main: string, docWarnings: readonly PackWarning[], inputBytes: number,
  assets: ViewerAssets, options: CompileOptions | undefined, usedFallback: boolean,
): CompileResult {
  const { js, css, jsSha256, cssSha256 } = assets;
  if (!isString(js) || !isString(css) || !isString(jsSha256) || !isString(cssSha256)
    || /<\/script|<!--/i.test(js) || /<\/style/i.test(css) || !BASE64_RE.test(jsSha256) || !BASE64_RE.test(cssSha256)) {
    throw new Error('unsafe viewer assets');
  }
  const lang = isString(options?.lang) && LANG_RE.test(options.lang) ? options.lang : 'en';
  // Title and footer get the Markdown's character cleanup, whichever caller built the document.
  const title = (isString(rawTitle) ? cleanLabel(rawTitle, MAX_LABEL) : '') || DEFAULT_TITLE;
  const attribution = options?.attribution;
  const footer = (isString(attribution) ? cleanLabel(attribution, MAX_LABEL) : '') || DEFAULT_FOOTER;
  const budget = options?.budget ?? DEFAULT_BUDGET;

  // Plain concatenation: css/js must land byte-exact or their CSP hashes stop matching.
  const html = '<!doctype html><html lang="' + lang + '" data-cp-js="no"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${jsSha256}'; `
    + `style-src 'sha256-${cssSha256}'; img-src data:; base-uri 'none'; form-action 'none'">`
    + '<title>' + escapeHtml(title) + '</title><style>' + css + '</style><script>' + js + '</script></head>'
    + '<body><a class="cp-skip" href="#main">Skip to content</a>' + SETTINGS_HTML + '<main id="main" tabindex="-1">' + main + '</main>'
    + '<div id="cp-live" class="cp-sr" aria-live="polite" aria-atomic="true"></div>'
    + '<footer class="cp-foot">' + escapeHtml(footer) + '</footer></body></html>';

  const totalBytes = utf8ByteLength(html);
  const jsBytes = utf8ByteLength(js);
  const cssBytes = utf8ByteLength(css);
  const contentBytes = utf8ByteLength(main);
  const shellBytes = totalBytes - jsBytes - cssBytes - contentBytes;
  const status: SizeStatus = totalBytes > budget.totalHardCap ? 'over-hard-cap'
    : totalBytes > budget.totalTarget ? 'over-target' : 'ok';
  const overBudgetParts: BudgetPart[] = [];
  if (totalBytes > budget.totalTarget) overBudgetParts.push('total');
  if (jsBytes > budget.js) overBudgetParts.push('js');
  if (cssBytes > budget.css) overBudgetParts.push('css');
  if (shellBytes > budget.shell) overBudgetParts.push('shell');

  const bytes = (n: number): string => n.toLocaleString('en-US');
  const warnings = [...docWarnings];
  if (status === 'over-hard-cap') {
    warnings.push(warning('pack-over-hard-cap', `This pack is ${bytes(totalBytes)} bytes, over the ${bytes(budget.totalHardCap)}-byte hard cap.`));
  } else if (status === 'over-target') {
    warnings.push(warning('pack-over-target', `This pack is ${bytes(totalBytes)} bytes, over the ${bytes(budget.totalTarget)}-byte target.`));
  }
  return {
    html,
    fileName: 'clearpack-' + slugify(title) + '.html',
    size: { inputBytes, totalBytes, contentBytes, jsBytes, cssBytes, shellBytes, budget, status, overBudgetParts },
    warnings,
    usedFallback,
  };
}

/** The emergency pack: same shell, escaped text in a <pre>. Falls back to empty assets, so it cannot throw. */
function emergency(title: string, text: string, assets: ViewerAssets, options: CompileOptions | undefined): CompileResult {
  const w = warning('pack-internal-error',
    'ClearPack hit an internal error, so this pack shows the text exactly as written, without its reading tools.');
  const main = '<h1>' + escapeHtml(title) + '</h1><p class="cp-warn">' + escapeHtml(w.message) + '</p>'
    + '<pre class="cp-raw">' + escapeHtml(text) + '</pre>';
  const inputBytes = utf8ByteLength(text);
  try {
    return assemble(title, main, [w], inputBytes, assets, options, true);
  } catch {
    return assemble(title, main, [w], inputBytes, EMPTY_ASSETS, undefined, true);
  }
}

function docTitle(doc: PackDocument): string {
  try {
    return (isString(doc.title) ? cleanLabel(doc.title, MAX_LABEL) : '') || DEFAULT_TITLE;
  } catch {
    return DEFAULT_TITLE;
  }
}

/** Best-effort Markdown-like text of a document, for the emergency pack. */
function docText(doc: PackDocument): string {
  try {
    const math = (id: string): string => doc.math.find((m) => m.id === id)?.source ?? '';
    const runs = (rs: readonly InlineRun[]): string => rs.map((r) => (r.kind === 'math' ? `$${math(r.mathId)}$` : r.text)).join('');
    const line = (sentences: readonly Sentence[]): string => sentences.map((s) => runs(s.runs)).join(' ');
    const cardPart = (p: CardPart): string => (p.kind === 'p' ? runs(p.runs)
      : p.kind === 'math' ? `$$${math(p.mathId)}$$` : p.items.map((it) => '- ' + runs(it)).join('\n'));
    return doc.blocks.map((b) => {
      switch (b.kind) {
        case 'heading': return '#'.repeat(b.level) + ' ' + line(b.sentences);
        case 'paragraph': return line(b.sentences);
        case 'list': return b.items.map((it) => '- ' + line(it.sentences)).join('\n');
        case 'math': return `$$${math(b.mathId)}$$`;
        case 'rule': return '---';
        case 'card': return `:::check ${runs(b.question)}\n${b.body.map(cardPart).join('\n\n')}\n:::`;
      }
    }).join('\n\n');
  } catch {
    return '';
  }
}

function rawText(markdown: unknown, pack: PackOptions | undefined): string {
  try {
    const max = pack?.maxChars;
    return normalizeSource(isString(markdown) ? markdown : '', typeof max === 'number' && max >= 0 ? max : DEFAULT_MAX_CHARS).text;
  } catch {
    return '';
  }
}

function optionTitle(pack: PackOptions | undefined): string {
  try {
    const t = pack?.title;
    return (isString(t) ? cleanLabel(t, MAX_LABEL) : '') || DEFAULT_TITLE;
  } catch {
    return DEFAULT_TITLE;
  }
}

export function compilePack(doc: PackDocument, assets: ViewerAssets, options?: CompileOptions): CompileResult {
  try {
    return assemble(doc.title, renderMain(doc), doc.warnings, doc.stats.sourceBytes, assets, options, false);
  } catch {
    return emergency(docTitle(doc), docText(doc), assets, options);
  }
}

/** buildPack + compilePack; on any internal error, the emergency pack of the raw Markdown. */
export function exportPack(markdown: string, assets: ViewerAssets, pack?: PackOptions, compile?: CompileOptions): CompileResult {
  return exportPackWith(buildPack, markdown, assets, pack, compile);
}

/** exportPack with an injectable builder: the test seam for the emergency path. */
export function exportPackWith(
  build: Builder, markdown: string, assets: ViewerAssets, pack?: PackOptions, compile?: CompileOptions,
): CompileResult {
  try {
    const doc = build(markdown, pack);
    return assemble(doc.title, renderMain(doc), doc.warnings, doc.stats.sourceBytes, assets, compile, false);
  } catch {
    return emergency(optionTitle(pack), rawText(markdown, pack), assets, compile);
  }
}
