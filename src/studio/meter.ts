/**
 * The byte meter (Studio only). Every number is measured from the exact exported bytes; the only outside
 * number is a baseline the author measured and typed in themselves (name, bytes, date, method), and the
 * comparison is shown only when that baseline exists. The static check counts external references found by
 * scanPack; it is never presented as proof that the pack works offline (that is tested by hand: TESTING.md).
 */
import type { CompileResult } from '../core/types.ts';
import type { ScanReport, ScanRule } from '../core/packScan.ts';

export interface BaselineEntry { readonly bytes: number; readonly label: string; readonly measuredOn: string; readonly method: string }
export type MeterPartName = 'content' | 'reading tools (JS)' | 'styles' | 'page shell';
export interface MeterRow { readonly name: MeterPartName; readonly bytes: number; readonly pctOfTarget: number }
export interface MeterModel {
  readonly inputBytes: number; readonly packBytes: number;
  readonly parts: readonly MeterRow[];
  readonly targetBytes: number; readonly hardCapBytes: number;
  readonly baseline: BaselineEntry | null; readonly packToBaselineRatio: number | null;
  readonly staticCheck: { readonly externalRefs: number };
}

/** Scanner rules that mean "this pack would reach outside itself". */
const EXTERNAL: ReadonlySet<ScanRule> = new Set<ScanRule>([
  'script-with-src', 'link-element', 'css-import', 'css-url', 'remote-resource-attr', 'embedding-element',
]);

export function buildMeter(result: CompileResult, scan: ScanReport, baseline: BaselineEntry | null): MeterModel {
  const { size } = result;
  const target = size.budget.totalTarget;
  const row = (name: MeterPartName, bytes: number): MeterRow => ({ name, bytes, pctOfTarget: target > 0 ? (bytes / target) * 100 : 0 });
  return {
    inputBytes: size.inputBytes, packBytes: size.totalBytes,
    parts: [row('content', size.contentBytes), row('reading tools (JS)', size.jsBytes), row('styles', size.cssBytes), row('page shell', size.shellBytes)],
    targetBytes: target, hardCapBytes: size.budget.totalHardCap,
    baseline, packToBaselineRatio: baseline && baseline.bytes > 0 ? size.totalBytes / baseline.bytes : null,
    // One tag can trip two rules (a <link href=https:...> is both link-element and remote-resource-attr): count tags.
    staticCheck: { externalRefs: new Set(scan.findings.filter((f) => EXTERNAL.has(f.rule)).map((f) => f.offset)).size },
  };
}

const MAX_BASELINE_BYTES = 10_000_000_000;

/**
 * A baseline from the form, or null until it is complete and sane: a name, a whole number of bytes (commas and
 * spaces allowed, 1 B to 10 GB), a date and a method. Nothing is invented or filled in.
 */
export function parseBaseline(fields: { readonly label: string; readonly bytes: string; readonly measuredOn: string; readonly method: string }): BaselineEntry | null {
  const label = fields.label.trim().slice(0, 120);
  const measuredOn = fields.measuredOn.trim().slice(0, 40);
  const method = fields.method.trim().slice(0, 200);
  const digits = fields.bytes.replace(/[,\s_]/g, '');
  if (!/^\d{1,11}$/.test(digits)) return null;
  const bytes = Number(digits);
  if (label === '' || measuredOn === '' || method === '' || bytes < 1 || bytes > MAX_BASELINE_BYTES) return null;
  return { label, bytes, measuredOn, method };
}

export const formatBytes = (n: number): string => `${Math.round(n).toLocaleString('en-US')} B`;
export const formatPercent = (pct: number): string => `${pct < 10 ? pct.toFixed(1) : Math.round(pct).toString()}%`;

/** "This pack is 1.2% of the course page" / "The course page is 82 times larger": plain words, one sentence. */
export function baselineSentence(m: MeterModel): string | null {
  if (!m.baseline || m.packToBaselineRatio === null) return null;
  const times = 1 / m.packToBaselineRatio;
  const how = times >= 1.05 ? `${times >= 10 ? Math.round(times) : times.toFixed(1)} times the size of this pack` : 'about the same size as this pack';
  return `${m.baseline.label} (${formatBytes(m.baseline.bytes)}, measured ${m.baseline.measuredOn}: ${m.baseline.method}) is ${how}.`;
}
