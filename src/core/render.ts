/**
 * PackDocument -> the semantic HTML inside <main>. Pure strings; every piece of user text goes
 * through escapeHtml (the only escaping path). Phase 1 equations are static: caption, aria-hidden
 * MathML, a visually hidden reading, and a visible plain-language warning when the LaTeX had issues.
 */
import type { Block, HeadingBlock, HeadingLevel, InlineRun, MathExpression, MathId, PackDocument, Sentence } from './types.ts';
import { escapeHtml } from './text.ts';
import { renderMathML } from './mathml.ts';
import { sentenceDisplayText } from './pack.ts';

type MathLookup = (id: MathId) => MathExpression | null;

function lookup(doc: PackDocument): MathLookup {
  const byId = new Map(doc.math.map((m) => [m.id, m] as const));
  return (id) => byId.get(id) ?? null;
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

/** Static Phase 1 equation: the keyboard tree outline replaces the hidden reading in Phase 2. */
export function renderEquation(expr: MathExpression, index: number): string {
  const cap = `${expr.id}-cap`;
  return `<div class="cp-eq" role="group" aria-labelledby="${cap}">`
    + `<p class="cp-eq-cap" id="${cap}">Equation ${index}</p>`
    + `<div class="cp-dm">${renderMathML(expr)}</div>`
    + (isWholeFallback(expr) ? '' : `<p class="cp-sr">${escapeHtml(expr.speech)}</p>`)
    + issueNote(expr, 'p')
    + '</div>';
}

function renderRun(run: InlineRun, math: MathLookup): string {
  let html: string;
  if (run.kind === 'math') {
    const expr = math(run.mathId);
    html = expr ? renderInlineMath(expr) + (expr.issues.length > 0 ? ' ' + issueNote(expr, 'span') : '') : '';
  } else {
    html = escapeHtml(run.text);
  }
  if (run.em) html = `<em>${html}</em>`;
  if (run.strong) html = `<strong>${html}</strong>`;
  return html;
}

/** One sentence as an anchor target (the later checklist links to #s<n>). */
export function renderSentence(doc: PackDocument, s: Sentence): string {
  return sentenceHtml(s, lookup(doc));
}

function sentenceHtml(s: Sentence, math: MathLookup): string {
  return `<span id="${escapeHtml(s.id)}" class="cp-s" tabindex="-1">${s.runs.map((r) => renderRun(r, math)).join('')}</span>`;
}

const sentencesHtml = (sentences: readonly Sentence[], math: MathLookup): string =>
  sentences.map((s) => sentenceHtml(s, math)).join(' ');

/** The document's first heading when its text is the title; it is then rendered in place as the <h1>. */
function titleHeading(doc: PackDocument): HeadingBlock | null {
  const first = doc.blocks.find((b): b is HeadingBlock => b.kind === 'heading');
  if (!first) return null;
  const text = first.sentences.map((s) => sentenceDisplayText(s, doc.math)).join(' ').trim();
  return text === doc.title ? first : null;
}

export function renderMain(doc: PackDocument): string {
  const math = lookup(doc);
  const top = titleHeading(doc);
  // Blocks before the title heading (a course banner, a rule) stay above it, in source order.
  let html = top ? '' : `<h1>${escapeHtml(doc.title)}</h1>`;
  // Heading levels nest under the single <h1> and never skip: each heading sits one below its nearest shallower ancestor.
  const stack: { readonly source: number; readonly rendered: number }[] = [];
  let equation = 0;
  const block = (b: Block): string => {
    switch (b.kind) {
      case 'heading': {
        while (stack.length > 0 && (stack[stack.length - 1]?.source ?? 0) >= b.level) stack.pop();
        const level = Math.min(6, (stack[stack.length - 1]?.rendered ?? 1) + 1) as HeadingLevel;
        stack.push({ source: b.level, rendered: level });
        return `<h${level}>${sentencesHtml(b.sentences, math)}</h${level}>`;
      }
      case 'paragraph': return `<p>${sentencesHtml(b.sentences, math)}</p>`;
      case 'list': {
        const tag = b.ordered ? 'ol' : 'ul';
        const start = b.ordered && b.start !== 1 ? ` start="${escapeHtml(String(Math.trunc(b.start)))}"` : '';
        return `<${tag}${start}>${b.items.map((it) => `<li>${sentencesHtml(it.sentences, math)}</li>`).join('')}</${tag}>`;
      }
      case 'math': {
        const expr = math(b.mathId);
        equation++;
        return expr ? renderEquation(expr, equation) : '';
      }
      case 'rule': return '<hr>';
    }
  };
  for (const b of doc.blocks) html += b === top ? `<h1>${sentencesHtml(b.sentences, math)}</h1>` : block(b);
  return html;
}
