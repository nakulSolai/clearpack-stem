/**
 * DOM/ARIA contract shared by core/render.ts (writes it) and viewer/runtime.ts (reads it).
 * Types plus one constant; no DOM access here (core purity gate).
 */
import type { PromptStepId } from './types.ts';

export type AttrNode = 'data-cp-n';          // on each MathML element: the treeitem id (MathNodeId) it draws
export type AttrPart = 'data-cp-p';          // on each treeitem: short part/kind word for the "Path:" readout
export type AttrKinds = 'data-cp-kinds';     // on each step <li>: space-separated PromptCategory list
export type AttrSrc = 'data-cp-src';         // on each step <li>: SentenceId
export type AttrSet = 'data-cp-set';         // settings control -> SettingName
export type AttrAct = 'data-cp-act';         // runtime-wired button -> RuntimeAction
export type AttrPack = 'data-cp-pack';       // on #cp-steps: PackDocument.packId, the namespace of the saved steps
export type HtmlStateAttr = 'data-cp-theme' | 'data-cp-size' | 'data-cp-lh' | 'data-cp-motion' | 'data-cp-spot' | 'data-cp-onestep' | 'data-cp-js';
export type StepKindLabel = 'Do:' | 'Rule:' | 'Due:';
export type RuntimeAction = 'one-step' | 'step-prev' | 'step-next' | 'settings-reset' | 'term' | 'step-check';
/** 'spot' = Spotlight Mode: dims an equation's MathML while you explore it, except the focused part. */
export type SettingName = 'theme' | 'size' | 'lh' | 'motion' | 'spot' | 'speech';
export type SingletonId = 'main' | 'cp-live' | 'cp-help-math' | 'cp-steps' | 'cp-steps-h' | 'cp-steps-progress'
  | 'cp-store-note' | 'cp-doc-h' | 'cp-glossary' | 'cp-glossary-h' | 'cp-set' | 'cp-speech-note' | 'cp-about';
export type Theme = 'system' | 'light' | 'dark' | 'contrast';
export type TextSize = '100' | '125' | '150' | '200';
export type LineHeight = '1.5' | '1.8' | '2';
export type Motion = 'system' | 'reduce';
export type SettingsKey = 'cp:settings';
export type StepsKey = `cp:${string}:steps`;   // ${packId}; all file:// pages share ONE origin (verified)
export interface StoredSettings { readonly v: 1; readonly theme: Theme; readonly size: TextSize; readonly lh: LineHeight; readonly motion: Motion; readonly spot: boolean; readonly speech: boolean }
export interface StoredSteps { readonly v: 1; readonly done: readonly PromptStepId[]; readonly current: number; readonly oneStep: boolean }
/** Minimal storage surface; only viewer/runtime.ts passes window.localStorage (or null when it throws). */
export type StorageLike = { getItem(key: string): string | null; setItem(key: string, value: string): void } | null;
/** Read-aloud (Web Speech) is off by default: screen reader users would otherwise hear everything twice. */
export const DEFAULT_SETTINGS: StoredSettings = { v: 1, theme: 'system', size: '100', lh: '1.5', motion: 'system', spot: false, speech: false };
export const THEMES: readonly Theme[] = ['system', 'light', 'dark', 'contrast'];
export const TEXT_SIZES: readonly TextSize[] = ['100', '125', '150', '200'];
export const LINE_HEIGHTS: readonly LineHeight[] = ['1.5', '1.8', '2'];
export const MOTIONS: readonly Motion[] = ['system', 'reduce'];
/**
 * RULE: one utterance from the app per keypress, in addition to the screen reader's own focus/state speech.
 * A keypress either MOVES FOCUS (the screen reader speaks the focused name) or posts ONE of these to #cp-live.
 * Never both. Checkbox toggles post nothing extra. announce() clears #cp-live first so repeats are re-spoken.
 */
export type AnnounceText =
  | 'No smaller parts.' | 'Already at the whole equation.' | 'First part.' | 'Last part.'
  | `Path: ${string}.` | `${number} of ${number} steps done.` | `Step ${number} of ${number}. ${string}`
  | 'First step.' | 'Last step.' | 'Progress cannot be saved in this browser.';
