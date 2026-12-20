/**
 * Saved reading settings and checklist progress: pure functions, no DOM, Node-tested (state.test.ts).
 * Storage is injected as a StorageLike (dom.ts); only runtime.ts passes window.localStorage, or null when
 * merely touching it throws (a sandboxed preview, a locked-down browser). Nothing here ever throws:
 * corrupt or foreign JSON reads as the defaults, and a failed write returns false so the page can say so once.
 */
import {
  DEFAULT_SETTINGS, LINE_HEIGHTS, MOTIONS, TEXT_SIZES, THEMES,
  type SettingName, type SettingsKey, type StepsKey, type StorageLike, type StoredSettings, type StoredSteps,
} from '../core/dom.ts';
import type { PromptStepId } from '../core/types.ts';

export interface SafeStore { get(key: SettingsKey | StepsKey): string | null; set(key: SettingsKey | StepsKey, value: string): boolean }

export function createStore(storage: StorageLike): SafeStore {
  return {
    get: (key) => {
      try {
        const v = storage ? storage.getItem(key) : null;
        return typeof v === 'string' ? v : null;
      } catch {
        return null;
      }
    },
    set: (key, value) => {
      try {
        if (!storage) return false;
        storage.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** The parsed object, or {} for null, corrupt JSON, arrays and primitives. */
function record(raw: string | null): Record<string, unknown> {
  try {
    const v: unknown = raw === null ? null : JSON.parse(raw);
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.find((a) => a === v) ?? fallback;

/** Settings from storage: every field validated on its own, so one bad value never resets the others. */
export function parseSettings(raw: string | null): StoredSettings {
  const r = record(raw);
  const d = DEFAULT_SETTINGS;
  return {
    v: 1, theme: pick(r.theme, THEMES, d.theme), size: pick(r.size, TEXT_SIZES, d.size), lh: pick(r.lh, LINE_HEIGHTS, d.lh),
    motion: pick(r.motion, MOTIONS, d.motion), spot: r.spot === true, speech: r.speech === true,
  };
}

/** Settings with one control's new value; an unknown name or value leaves them unchanged. */
export function withSetting(s: StoredSettings, name: string, value: string | boolean): StoredSettings {
  switch (name as SettingName) {
    case 'theme': return { ...s, theme: pick(value, THEMES, s.theme) };
    case 'size': return { ...s, size: pick(value, TEXT_SIZES, s.size) };
    case 'lh': return { ...s, lh: pick(value, LINE_HEIGHTS, s.lh) };
    case 'motion': return { ...s, motion: pick(value, MOTIONS, s.motion) };
    case 'spot': return typeof value === 'boolean' ? { ...s, spot: value } : s;
    case 'speech': return typeof value === 'boolean' ? { ...s, speech: value } : s;
    default: return s;
  }
}

const MAX_STEPS = 10_000;
const STEP_ID = /^t[1-9]\d{0,4}$/;

/** Checklist progress from storage: only well-formed, distinct step ids; a whole-number current step. */
export function parseSteps(raw: string | null): StoredSteps {
  const r = record(raw);
  const done = Array.isArray(r.done)
    ? [...new Set(r.done.filter((x): x is PromptStepId => typeof x === 'string' && STEP_ID.test(x)))].slice(0, MAX_STEPS) : [];
  const current = typeof r.current === 'number' && Number.isInteger(r.current) && r.current >= 0 && r.current < MAX_STEPS ? r.current : 0;
  return { v: 1, done, current, oneStep: r.oneStep === true };
}

/** `current` kept inside 0 .. count-1 (0 when there are no steps). */
export const clampStep = (current: number, count: number): number => Math.max(0, Math.min(current, count - 1));
