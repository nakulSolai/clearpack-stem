/**
 * PackDocument -> the semantic HTML inside <main>. Pure strings; every piece of user text goes
 * through escapeHtml (the only escaping path). A display equation is aria-hidden MathML (for sight) plus
 * a keyboard tree outline (APG treeview; the only thing a screen reader speaks), and a visible
 * plain-language warning when the LaTeX had issues.
 *
 * Page order inside <main>: the title (<h1>), the checklist (#cp-steps), "Full text" (#cp-doc-h) and the
 * document, then the glossary (#cp-glossary). Every link is a plain #fragment, so a downloaded pack jumps and
 * highlights (:target) with no script at all.
 */
import type {
  Block, CardBlock, CardPart, GlossaryUse, HeadingBlock, HeadingLevel, InlineRun, MathExpression, MathId, MathNode, PackDocument,
  PromptCategory, PromptStep, PromptStepId, Sentence, SentenceId,
} from './types.ts';
import type { StepKindLabel } from './dom.ts';
import { escapeHtml } from './text.ts';
import { renderMathML } from './mathml.ts';
import { sentenceDisplayText } from './pack.ts';
import { childrenOf } from './mathTree.ts';
import { kindLabel, partLabel, partWord, treeItemName } from './mathSpeech.ts';

type MathLookup = (id: MathId) => MathExpression | null;

/** What a sentence needs to render: math, the definitions of first-use terms, and its checklist step. */
interface Ctx {
  readonly math: MathLookup;
  readonly defs: ReadonlyMap<string, GlossaryUse>;
  readonly stepOf: ReadonlyMap<SentenceId, PromptStepId>;
}

function lookup(doc: PackDocument): MathLookup {
  const byId = new Map(doc.math.map((m) => [m.id, m] as const));
  return (id) => byId.get(id) ?? null;
}

function contextOf(doc: PackDocument): Ctx {
  return {
    math: lookup(doc),
    defs: new Map(doc.glossary.map((g) => [g.entryId, g] as const)),
    stepOf: new Map(doc.prompt.steps.flatMap((st) => (st.sentenceId === null ? [] : [[st.sentenceId, st.id] as const]))),
  };
}

/**
 * Each piece of math is spoken once. A whole-expression fallback has no hidden reading, because the
 * visible warning already reads the typed LaTeX; a local fallback keeps the reading (which includes
 * that LaTeX) and hides the warning's copy from screen readers instead.
 */
const isWholeFallback = (expr: MathExpression): boolean => expr.root.kind === 'fallback';

/** Visible note naming each distinct problem and showing the typed LaTeX. */
function issueNote(expr: MathExpression, tag: 'p' | 'span'): string {
  if (expr.issues.length === 0) return '';
  const messages = [...new Set(expr.issues.map((i) => i.message))].map(escapeHtml).join(' ');
  const code = isWholeFallback(expr) ? '<code>' : '<code aria-hidden="true">';
  return `<${tag} class="cp-warn cp-mw">Math warning: ${messages} Typed as: ${code}${escapeHtml(expr.source)}</code></${tag}>`;
}

export function renderInlineMath(expr: MathExpression): string {
  const reading = isWholeFallback(expr) ? '' : `<span class="cp-sr">${escapeHtml(expr.speech)}</span>`;
  return `<span class="cp-im">${renderMathML(expr)}${reading}</span>`;
}

/**
 * Longest spoken name kept in full below the root. Longer interior parts read as "part: kind"
 * ("numerator: sum of 3 terms"); Down still reaches every piece, and the root always keeps the full reading.
 */
export const TREE_LABEL_MAX = 160;

function itemLabel(n: MathNode, parent: MathNode | null): string {
  const full = treeItemName(n, parent);
  if (parent === null || full.length <= TREE_LABEL_MAX) return full;
  const part = partLabel(n, parent);
  return part ? `${part}: ${kindLabel(n)}` : kindLabel(n);
}

/**
 * One treeitem and its subtree. Its name comes only from its own label span (aria-labelledby), so a
 * parent's name never swallows its children's text. Every item starts collapsed; runtime.ts expands the
 * ancestors of the focused item. Ids are path ids, so each matches the MathML element with data-cp-n.
 */
function treeItem(n: MathNode, parent: MathNode | null): string {
  const id = escapeHtml(n.id);
  const kids = childrenOf(n);
  const group = kids.length > 0 ? `<ul role="group">${kids.map((k) => treeItem(k, n)).join('')}</ul>` : '';
  return `<li role="treeitem" id="${id}" tabindex="${parent === null ? 0 : -1}" aria-labelledby="${id}-l"`
    + ` data-cp-p="${escapeHtml(partWord(n, parent))}"${kids.length > 0 ? ' aria-expanded="false"' : ''}>`
    + `<span class="cp-ti" id="${id}-l">${escapeHtml(itemLabel(n, parent))}</span>${group}</li>`;
}

/** Shown once, before the first explorable equation (id cp-help-math). */
export const MATH_HELP = 'Each equation has a reading you can explore with the keyboard. Tab to the reading below an equation, '
  + 'then press Down to go into a part, Up to step back out, Left or Right to move between parts, '
  + 'Home to return to the whole equation, and Enter to hear where you are.';

/**
 * A display equation: an aria-hidden caption line ("Equation 1", then the live breadcrumb of the focused part,
 * which runtime.ts fills in), the aria-hidden MathML and the tree outline inside one horizontally scrollable
 * wrapper (it holds focusable items, so keyboard users can scroll it), the warning, and a collapsed LaTeX source.
 * The tree is named by the caption's first span only, so the breadcrumb never changes the tree's name.
 * A whole-expression fallback has no tree: its warning reads the typed LaTeX.
 */
export function renderEquation(expr: MathExpression, index: number): string {
  const cap = `${expr.id}-cap`;
  if (isWholeFallback(expr)) {
    return `<div class="cp-eq"><p class="cp-eq-cap">Equation ${index}</p>`
      + `<div class="cp-scroll"><div class="cp-dm">${renderMathML(expr)}</div></div>${issueNote(expr, 'p')}</div>`;
  }
  return `<div class="cp-eq"><p class="cp-eq-cap" aria-hidden="true"><span id="${cap}">Equation ${index}</span><span class="cp-crumb"></span></p>`
    + `<div class="cp-scroll"><div class="cp-dm">${renderMathML(expr)}</div>`
    + `<ul class="cp-tree" role="tree" aria-labelledby="${cap}">${treeItem(expr.root, null)}</ul></div>`
    + issueNote(expr, 'p')
    // With issues, the warning already shows the typed LaTeX; a second copy would be read twice.
    + (expr.issues.length > 0 ? '' : `<details class="cp-src"><summary>LaTeX source</summary><code>${escapeHtml(expr.source)}</code></details>`)
    + '</div>';
}

/**
 * A term's first use is a disclosure button followed by its hidden definition (one open at a time, Escape
 * closes it and returns focus: runtime.ts). Later uses, and terms where buttons are not allowed (headings), stay
 * plain text; the static glossary lists every term either way.
 */
function termHtml(run: InlineRun & { readonly kind: 'term' }, ctx: Ctx, buttons: boolean): string {
  const def = run.first && buttons ? ctx.defs.get(run.entryId) : undefined;
  if (!def) return escapeHtml(run.text);
  const id = escapeHtml(`${run.hitId}-def`);
  return `<button type="button" class="cp-term" aria-expanded="false" aria-controls="${id}" data-cp-act="term">${escapeHtml(run.text)}</button>`
    + `<span class="cp-def" id="${id}" hidden><b>${escapeHtml(def.term)}:</b> ${escapeHtml(def.definition)}</span>`;
}

function renderRun(run: InlineRun, ctx: Ctx, buttons: boolean): string {
  let html: string;
  if (run.kind === 'math') {
    const expr = ctx.math(run.mathId);
    html = expr ? renderInlineMath(expr) + (expr.issues.length > 0 ? ' ' + issueNote(expr, 'span') : '') : '';
  } else if (run.kind === 'term') {
    html = termHtml(run, ctx, buttons);
  } else {
    html = escapeHtml(run.text);
  }
  if (run.em) html = `<em>${html}</em>`;
  if (run.strong) html = `<strong>${html}</strong>`;
  return html;
}

const stepNumber = (id: PromptStepId): string => id.slice(1);

/** One sentence as an anchor target (#sN). A sentence with a checklist step ends with a link back to it (#tN). */
export function renderSentence(doc: PackDocument, s: Sentence, buttons = true): string {
  return sentenceHtml(s, contextOf(doc), buttons);
}

function sentenceHtml(s: Sentence, ctx: Ctx, buttons: boolean): string {
  const step = ctx.stepOf.get(s.id);
  const back = step ? ` <a class="cp-back" href="#${escapeHtml(step)}">Step ${escapeHtml(stepNumber(step))}</a>` : '';
  return `<span id="${escapeHtml(s.id)}" class="cp-s" tabindex="-1">${s.runs.map((r) => renderRun(r, ctx, buttons)).join('')}${back}</span>`;
}

const sentencesHtml = (sentences: readonly Sentence[], ctx: Ctx, buttons = true): string =>
  sentences.map((s) => sentenceHtml(s, ctx, buttons)).join(' ');

export const STEP_LABEL: Readonly<Record<PromptCategory, StepKindLabel>> = { action: 'Do:', constraint: 'Rule:', deadline: 'Due:' };

/**
 * One checklist row: a checkbox whose label holds the visible kind prefixes, the sentence and the verbatim
 * "when" phrase, then a plain link to the sentence. No term buttons here (they never go inside a label).
 */
function stepRow(st: PromptStep): string {
  const id = escapeHtml(st.id);
  const kinds = st.categories.filter((c) => c !== 'deadline').map((c) => `<b class="cp-k">${STEP_LABEL[c]}</b> `).join('');
  const due = st.categories.includes('deadline') && st.when !== null
    ? ` <span class="cp-due"><b class="cp-k">${STEP_LABEL.deadline}</b> ${escapeHtml(st.when)}</span>` : '';
  // An explicit value keeps the number right when one-step mode hides the other rows (hidden rows do not count).
  // A step added by the author (stepEdits.ts) has no sentence: no data-cp-src and no link, so nothing can dangle.
  const src = st.sentenceId === null ? '' : ` data-cp-src="${escapeHtml(st.sentenceId)}"`;
  const link = st.sentenceId === null ? '' : ` <a class="cp-go" href="#${escapeHtml(st.sentenceId)}">Show in text</a>`;
  return `<li id="${id}" value="${escapeHtml(stepNumber(st.id))}" data-cp-kinds="${escapeHtml(st.categories.join(' '))}"${src}>`
    + `<input type="checkbox" id="${id}-c" data-cp-act="step-check"><label for="${id}-c">${kinds}${escapeHtml(st.text)}${due}</label>${link}</li>`;
}

export const STEPS_HELP = 'What the text asks you to do (Do), the rules your work must follow (Rule) and when it is due (Due). '
  + 'Each step links to its sentence, and each of those sentences links back here.';

/** The checklist: progress line, storage note (shown by runtime.ts only if saving fails), one-step controls, rows. */
export function renderSteps(doc: PackDocument): string {
  const steps = doc.prompt.steps;
  if (steps.length === 0) return '';
  return `<section id="cp-steps" aria-labelledby="cp-steps-h" data-cp-pack="${escapeHtml(doc.packId)}"><h2 id="cp-steps-h">Checklist</h2>`
    + `<p class="cp-help">${escapeHtml(STEPS_HELP)}</p>`
    + `<p id="cp-steps-progress">0 of ${steps.length} steps done.</p>`
    + '<p id="cp-store-note" class="cp-warn" hidden>Progress cannot be saved in this browser.</p>'
    + '<p class="cp-bar"><button type="button" data-cp-act="one-step" aria-pressed="false">One step at a time</button> '
    + '<button type="button" data-cp-act="step-prev">Previous step</button> <button type="button" data-cp-act="step-next">Next step</button></p>'
    + `<ol class="cp-steps">${steps.map(stepRow).join('')}</ol></section>`;
}

/** The static glossary: every term the text uses, as a definition list (the zero-script alternative format). */
export function renderGlossary(doc: PackDocument): string {
  if (doc.glossary.length === 0) return '';
  const rows = doc.glossary.map((g) => `<dt>${escapeHtml(g.term)}</dt><dd>${escapeHtml(g.definition)}</dd>`).join('');
  return `<section aria-labelledby="cp-glossary-h"><h2 id="cp-glossary-h">Glossary</h2><dl id="cp-glossary">${rows}</dl></section>`;
}

/** The document's first heading when its text is the title; it is then rendered in place as the <h1>. */
function titleHeading(doc: PackDocument): HeadingBlock | null {
  const first = doc.blocks.find((b): b is HeadingBlock => b.kind === 'heading');
  if (!first) return null;
  const text = first.sentences.map((s) => sentenceDisplayText(s, doc.math)).join(' ').trim();
  return text === doc.title ? first : null;
}

export function renderMain(doc: PackDocument): string {
  const ctx = contextOf(doc);
  const top = titleHeading(doc);
  const steps = renderSteps(doc);
  // With a checklist, the document sits under its own "Full text" heading, so its headings start one level lower.
  const intro = steps === '' ? '' : `${steps}<h2 id="cp-doc-h">Full text</h2>`;
  const base = steps === '' ? 1 : 2;
  // Blocks before the title heading (a course banner, a rule) stay above it, in source order.
  let html = top ? '' : `<h1>${escapeHtml(doc.title)}</h1>${intro}`;
  // Heading levels nest under the single <h1> and never skip: each heading sits one below its nearest shallower ancestor.
  const stack: { readonly source: number; readonly rendered: number }[] = [];
  let equation = 0;
  let helped = false;
  const equationHtml = (mathId: MathId): string => {
    const expr = ctx.math(mathId);
    if (!expr) return '';
    equation++;
    const help = !helped && !isWholeFallback(expr) ? `<p class="cp-help" id="cp-help-math">${escapeHtml(MATH_HELP)}</p>` : '';
    if (help) helped = true;
    return help + renderEquation(expr, equation);
  };
  const runsHtml = (runs: readonly InlineRun[]): string => runs.map((r) => renderRun(r, ctx, false)).join('');
  const cardPart = (part: CardPart): string => {
    switch (part.kind) {
      case 'p': return `<p>${runsHtml(part.runs)}</p>`;
      case 'list': {
        const tag = part.ordered ? 'ol' : 'ul';
        return `<${tag}>${part.items.map((it) => `<li>${runsHtml(it)}</li>`).join('')}</${tag}>`;
      }
      case 'math': return equationHtml(part.mathId);
    }
  };
  /** A native <details>: keyboard accessible, no script, and printable. The answer stays out of PromptClear. */
  const card = (b: CardBlock): string => {
    const q = runsHtml(b.question);
    return `<details class="cp-card"><summary><b class="cp-k">Self-check${q === '' ? '' : ':'}</b>${q === '' ? '' : ' ' + q}</summary>`
      + `<div class="cp-ans">${b.body.map(cardPart).join('')}</div></details>`;
  };
  const block = (b: Block): string => {
    switch (b.kind) {
      case 'heading': {
        while (stack.length > 0 && (stack[stack.length - 1]?.source ?? 0) >= b.level) stack.pop();
        const level = Math.min(6, (stack[stack.length - 1]?.rendered ?? base) + 1) as HeadingLevel;
        stack.push({ source: b.level, rendered: level });
        return `<h${level}>${sentencesHtml(b.sentences, ctx, false)}</h${level}>`;
      }
      case 'paragraph': return `<p>${sentencesHtml(b.sentences, ctx)}</p>`;
      case 'list': {
        const tag = b.ordered ? 'ol' : 'ul';
        const start = b.ordered && b.start !== 1 ? ` start="${escapeHtml(String(Math.trunc(b.start)))}"` : '';
        return `<${tag}${start}>${b.items.map((it) => `<li>${sentencesHtml(it.sentences, ctx)}</li>`).join('')}</${tag}>`;
      }
      case 'math': return equationHtml(b.mathId);
      case 'rule': return '<hr>';
      case 'card': return card(b);
    }
  };
  for (const b of doc.blocks) html += b === top ? `<h1>${sentencesHtml(b.sentences, ctx, false)}</h1>${intro}` : block(b);
  return html + renderGlossary(doc);
}
