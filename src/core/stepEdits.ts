/**
 * Author edits to the checklist, applied in the Studio right before compilePack(). buildPack() stays pure and
 * deterministic; this is a second pure step over its result. With no edits the document comes back unchanged
 * (the same object), so an unedited export is byte-identical to `npm run build`.
 *
 * Edits are keyed by a step's original wording (PromptStep.text), not its id: the Studio re-analyzes the text on
 * every keystroke, and step ids shift whenever a sentence is added above, but a step's wording only changes when
 * that sentence does (and then the edit no longer applies, which is the honest outcome).
 */
import type { PackDocument, PromptCategory, PromptStep, PromptStepId } from './types.ts';
import { cleanLabel } from './pack.ts';
import { packHash } from './text.ts';
import { STEP_LABEL } from './render.ts';

export interface StepEdits {
  /** Original wording of each step to leave out (a false positive). */
  readonly exclude: readonly string[];
  /** [original wording, new wording]: shown instead; an empty new wording keeps the original. */
  readonly rewrite: readonly (readonly [string, string])[];
  /** Steps the author adds by hand: "Do:" rows with no source sentence, after the found steps. */
  readonly add: readonly string[];
}

export const NO_EDITS: StepEdits = { exclude: [], rewrite: [], add: [] };
export const MAX_STEP_CHARS = 300;
export const MAX_ADDED_STEPS = 50;

const clean = (text: string): string => cleanLabel(text, MAX_STEP_CHARS);

/** Returns the document with the edits applied: steps left out, reworded or added, renumbered t1..tN. */
export function applyStepEdits(doc: PackDocument, edits: StepEdits): PackDocument {
  const exclude = new Set(edits.exclude);
  const rewrite = new Map(edits.rewrite.map(([from, to]) => [from, clean(to)] as const).filter(([, to]) => to !== ''));
  const added = edits.add.map(clean).filter((t) => t !== '').slice(0, MAX_ADDED_STEPS);
  const kept = doc.prompt.steps.filter((st) => !exclude.has(st.text));
  const reworded = kept.some((st) => (rewrite.get(st.text) ?? st.text) !== st.text);
  if (kept.length === doc.prompt.steps.length && added.length === 0 && !reworded) return doc;

  const steps: PromptStep[] = [
    ...kept.map((st) => ({ ...st, text: rewrite.get(st.text) ?? st.text })),
    ...added.map((text): PromptStep => ({ id: 't0', sentenceId: null, itemIds: [], categories: ['action'], text, when: null })),
  ].map((st, i) => ({ ...st, id: `t${i + 1}` as PromptStepId }));
  const keptItems = new Set(kept.flatMap((st) => st.itemIds));
  const items = doc.prompt.items.filter((it) => keptItems.has(it.id));
  const count = (c: PromptCategory): number => items.filter((it) => it.category === c).length;
  // A new id namespace for saved progress: an edited checklist is a different list of steps.
  const packId = packHash(`${doc.packId}\n${JSON.stringify(steps.map((st) => [st.sentenceId, st.text]))}`);
  return {
    ...doc, packId, prompt: { items, steps },
    stats: { ...doc.stats, actions: count('action'), constraints: count('constraint'), deadlines: count('deadline') },
  };
}

/** The checklist as plain text, for pasting into notes, a planner or an email. */
export function checklistText(doc: PackDocument): string {
  const rows = doc.prompt.steps.map((st, i) => {
    const kinds = st.categories.filter((c) => c !== 'deadline').map((c) => STEP_LABEL[c]).join(' ');
    const due = st.categories.includes('deadline') && st.when !== null ? ` (${STEP_LABEL.deadline} ${st.when})` : '';
    return `${i + 1}. [ ] ${kinds === '' ? '' : `${kinds} `}${st.text}${due}`;
  });
  return [`Checklist: ${doc.title}`, '', ...(rows.length > 0 ? rows : ['(no steps found)'])].join('\n');
}
