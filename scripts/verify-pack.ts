/**
 * verify:pack, the offline + safety gate. Compiles every sample through the real compiler, scans it,
 * runs the hostile corpus, prints a summary and writes dist/packs/report.json.
 * Exit 0 = pass, 1 = a check failed, 2 = infrastructure error (e.g. esbuild failure).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as esbuild from 'esbuild';
import type { BudgetPart, CompileResult, PackWarning, SizeStats, ViewerAssets, WarningCode } from '../src/core/types.ts';
import type { ScanReport } from '../src/core/packScan.ts';
import { exportPack } from '../src/core/compiler.ts';
import { allSentences, buildPack } from '../src/core/pack.ts';
import { scanPack } from '../src/core/packScan.ts';
import { INJECTION_CASES, MALFORMED_CASES } from '../src/core/testdata.ts';
import { buildViewerAssets, sha256Base64 } from './assets.ts';
import { buildSamplePacks, PACKS_DIR, ROOT } from './packs.ts';
import type { BuiltPack } from './packs.ts';

export interface CheckFailure { readonly check: string; readonly subject: string; readonly detail: string }
export interface VerifyReport {
  readonly ok: boolean;
  readonly samples: readonly {
    readonly name: string; readonly size: SizeStats; readonly scan: ScanReport; readonly warnings: readonly PackWarning[]; readonly deterministic: boolean;
    readonly prompt: { readonly actions: number; readonly constraints: number; readonly deadlines: number; readonly steps: number; readonly glossaryTerms: number; readonly glossaryHits: number };
  }[];
  readonly corpus: readonly { readonly name: string; readonly threw: boolean; readonly ms: number; readonly warningCodes: readonly WarningCode[] }[];
  readonly failures: readonly CheckFailure[];
  readonly toolchain: { readonly node: string; readonly esbuild: string; readonly typescript: string };
}

const TARGET_BYTES = 100_000;
const MAX_MS = 500;
/** Raw tags from INJECTION_CASES that must never survive unescaped. Injected on*= attributes are caught by the scan. */
const INJECTION_MARKERS = ['<script>alert', '<img src=x', '<svg onload'];

const fmt = (n: number): string => n.toLocaleString('en-US');
const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

async function typescriptVersion(): Promise<string> {
  try {
    const pkg = JSON.parse(await readFile(join(ROOT, 'node_modules', 'typescript', 'package.json'), 'utf8')) as { version?: unknown };
    return String(pkg.version);
  } catch {
    return 'unknown';
  }
}

/** Markers found in the page once the single runtime <script> is cut out. */
function injectionLeaks(html: string, js: string): string[] {
  const runtime = `<script>${js}</script>`;
  const at = html.indexOf(runtime);
  const outside = (at < 0 ? html : html.slice(0, at) + html.slice(at + runtime.length)).toLowerCase();
  return INJECTION_MARKERS.filter((m) => outside.includes(m));
}

function printSummary(report: VerifyReport, budgetNotes: readonly string[]): void {
  const header = ['sample', 'total', 'js', 'css', 'content', 'shell', 'status', 'scan errors', 'warnings'];
  const rows = report.samples.map((s) => {
    const warned = s.warnings.filter((w) => w.severity === 'warning').length;
    return [s.name, fmt(s.size.totalBytes), fmt(s.size.jsBytes), fmt(s.size.cssBytes), fmt(s.size.contentBytes),
      fmt(s.size.shellBytes), s.size.status, String(s.scan.errorCount), `${warned} warning / ${s.warnings.length - warned} info`];
  });
  const widths = header.map((h, c) => Math.max(h.length, ...rows.map((r) => (r[c] ?? '').length)));
  const line = (cells: readonly string[]): string => cells.map((cell, c) => (c === 0 || c >= 6 ? cell.padEnd(widths[c] ?? 0) : cell.padStart(widths[c] ?? 0))).join('  ');
  console.log(`\nverify:pack: ${report.samples.length} pack(s), ${report.corpus.length} corpus input(s); bytes are UTF-8, uncompressed\n`);
  console.log(line(header));
  for (const r of rows) console.log(line(r));
  const slowest = report.corpus.reduce((m, c) => Math.max(m, c.ms), 0);
  console.log(`\ncorpus: ${report.corpus.filter((c) => !c.threw).length}/${report.corpus.length} compiled without throwing; slowest ${slowest} ms (limit ${MAX_MS} ms)`);
  console.log('\nPromptClear + glossary (every step links to a sentence anchor in its pack):');
  for (const s of report.samples) {
    const p = s.prompt;
    console.log(`  ${s.name.padEnd(14)} ${p.steps} steps: ${p.actions} do, ${p.constraints} rule, ${p.deadlines} due  ·  ${p.glossaryTerms} glossary terms, ${p.glossaryHits} uses`);
  }
  if (budgetNotes.length > 0) {
    console.log('\nbudget warnings (not failures):');
    for (const n of budgetNotes) console.log(`  ${n}`);
  }
  if (report.failures.length > 0) {
    console.log(`\nfailures (${report.failures.length}):`);
    for (const f of report.failures) console.log(`  [${f.check}] ${f.subject}: ${f.detail}`);
  }
  console.log(`\nverify:pack ${report.ok ? 'PASS' : 'FAIL'}  (report: ${join(PACKS_DIR, 'report.json')})`);
}

async function verify(): Promise<number> {
  let assets: ViewerAssets;
  let packs: readonly BuiltPack[];
  try {
    assets = await buildViewerAssets();
    packs = await buildSamplePacks(assets);
  } catch (err) {
    console.error(`verify:pack infrastructure error: ${message(err)}`);
    return 2;
  }

  const failures: CheckFailure[] = [];
  const fail = (check: string, subject: string, detail: string): void => { failures.push({ check, subject, detail }); };
  const scan = (html: string): ScanReport => scanPack(html, sha256Base64);
  const scanFailures = (check: string, subject: string, report: ScanReport): void => {
    for (const f of report.findings) fail(check, subject, `${f.rule} at ${f.offset}: ${f.excerpt}`);
  };
  const budgetNotes: string[] = [];

  const samples = packs.map((p) => {
    const { html, size, warnings, usedFallback } = p.result;
    const report = scan(html);
    if (size.totalBytes >= TARGET_BYTES) fail('size', p.name, `${fmt(size.totalBytes)} B is not under ${fmt(TARGET_BYTES)} B`);
    scanFailures('scan', p.name, report);
    if (report.scriptCount !== 1 || report.styleCount !== 1) {
      fail('one-script-one-style', p.name, `${report.scriptCount} <script>, ${report.styleCount} <style>`);
    }
    if (usedFallback) fail('no-fallback', p.name, 'an internal error forced the emergency pack');
    const deterministic = exportPack(p.markdown, assets).html === html;
    if (!deterministic) fail('deterministic', p.name, 'compiling twice gave different bytes');
    if (p.kind === 'demo') {
      for (const w of warnings) if (w.severity === 'warning') fail('demo-warnings', p.name, `${w.code}: ${w.message}`);
    }
    const partBytes: Readonly<Record<BudgetPart, number>> = { total: size.totalBytes, js: size.jsBytes, css: size.cssBytes, shell: size.shellBytes };
    // The viewer's JS (10,000 B) and CSS (8,000 B) budgets are hard gates; the shell budget is a note.
    for (const part of size.overBudgetParts) {
      if (part === 'total') continue;
      const detail = `${part} is ${fmt(partBytes[part])} B, over its ${fmt(size.budget[part])} B budget`;
      if (part === 'js' || part === 'css') fail('part-budget', p.name, detail);
      else budgetNotes.push(`${p.name}: ${detail}`);
    }
    // Every checklist step and item must point at a sentence that exists and has its anchor in the HTML.
    const doc = buildPack(p.markdown);
    const sentenceIds = new Set(allSentences(doc).map((x) => x.id));
    for (const st of doc.prompt.steps) {
      if (st.sentenceId === null || !sentenceIds.has(st.sentenceId) || !html.includes(`id="${st.sentenceId}"`)) fail('prompt-links', p.name, `step ${st.id} points at missing sentence ${st.sentenceId}`);
    }
    for (const it of doc.prompt.items) {
      if (!doc.prompt.steps.some((st) => st.itemIds.includes(it.id) && st.sentenceId === it.sentenceId)) fail('prompt-links', p.name, `item ${it.id} has no step`);
    }
    const prompt = {
      actions: doc.stats.actions, constraints: doc.stats.constraints, deadlines: doc.stats.deadlines,
      steps: doc.prompt.steps.length, glossaryTerms: doc.stats.glossaryTerms, glossaryHits: doc.stats.glossaryHits,
    };
    return { name: p.name, size, scan: report, warnings, deterministic, prompt };
  });

  const corpusCases = [
    ...MALFORMED_CASES.map((c) => ({ c, injection: false })),
    ...INJECTION_CASES.map((c) => ({ c, injection: true })),
  ];
  const corpus = corpusCases.map(({ c, injection }) => {
    let result: CompileResult | null = null;
    const t0 = performance.now();
    try {
      result = exportPack(c.markdown, assets);
    } catch (err) {
      fail('no-throw', c.name, message(err));
    }
    const ms = Math.round((performance.now() - t0) * 10) / 10;
    if (ms > MAX_MS) fail('time', c.name, `${ms} ms is over ${MAX_MS} ms`);
    const warningCodes = result ? result.warnings.map((w) => w.code) : [];
    if (result) {
      if (c.expectWarning !== undefined && !warningCodes.includes(c.expectWarning)) {
        fail('expected-warning', c.name, `missing ${c.expectWarning}; got [${warningCodes.join(', ')}]`);
      }
      scanFailures('corpus-scan', c.name, scan(result.html));
      if (injection) for (const leak of injectionLeaks(result.html, assets.js)) fail('injection', c.name, `unescaped "${leak}" outside the runtime script`);
    }
    return { name: c.name, threw: result === null, ms, warningCodes };
  });

  const host = packs.find((p) => p.kind === 'demo');
  if (host) {
    for (const c of MALFORMED_CASES) {
      const subject = `${host.name} + ${c.name}`;
      try {
        const r = exportPack(`${host.markdown}\n\n${c.markdown}`, assets);
        if (r.usedFallback) fail('appended', subject, 'fell back to the emergency pack');
        scanFailures('appended-scan', subject, scan(r.html));
      } catch (err) {
        fail('appended', subject, `threw: ${message(err)}`);
      }
    }
  }

  const report: VerifyReport = {
    ok: failures.length === 0,
    samples,
    corpus,
    failures,
    toolchain: { node: process.version, esbuild: esbuild.version, typescript: await typescriptVersion() },
  };
  try {
    await writeFile(join(PACKS_DIR, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  } catch (err) {
    console.error(`verify:pack infrastructure error: cannot write report.json: ${message(err)}`);
    return 2;
  }
  printSummary(report, budgetNotes);
  return report.ok ? 0 : 1;
}

process.exitCode = await verify().catch((err: unknown) => {
  console.error(`verify:pack infrastructure error: ${message(err)}`);
  return 2;
});
