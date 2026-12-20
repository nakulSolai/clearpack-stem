/**
 * Compiles the sample assignments into dist/packs/<name>.html plus a static index page.
 * Demo samples: src/samples/*.md except broken_math.md (the malformed-input demo), heldout_* (never tuned on;
 * covers heldout_prompt and heldout_v2_*)
 * and dev_* (edge-case evaluation text, not a demo).
 * Run directly with `node scripts/packs.ts`.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CompileResult, ViewerAssets } from '../src/core/types.ts';
import { exportPack } from '../src/core/compiler.ts';
import { escapeHtml } from '../src/core/text.ts';
import { buildViewerAssets } from './assets.ts';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const SAMPLES_DIR = join(ROOT, 'src', 'samples');
export const PACKS_DIR = join(ROOT, 'dist', 'packs');
const MALFORMED_DEMO = 'broken_math.md';

export type SampleKind = 'demo' | 'malformed-demo';
export interface Sample { readonly name: string; readonly kind: SampleKind; readonly source: string; readonly markdown: string }
export interface BuiltPack extends Sample { readonly result: CompileResult; readonly file: string }

/** Keeps the pipeline running before any sample Markdown exists. */
const FALLBACK_SAMPLE = `# Fallback Sample

This built-in sample stands in until src/samples has Markdown files.

$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$

Solve the equation and submit your work by Friday at 5 p.m.
`;

export async function loadSamples(dir: string = SAMPLES_DIR): Promise<Sample[]> {
  let files: string[];
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith('.md')).sort();
  } catch {
    files = [];
  }
  const read = async (f: string): Promise<string> => (await readFile(join(dir, f), 'utf8')).replace(/^\uFEFF/, '');
  const samples: Sample[] = [];
  for (const f of files) {
    if (f === MALFORMED_DEMO || f.startsWith('heldout_') || f.startsWith('dev_')) continue;
    samples.push({ name: basename(f, '.md'), kind: 'demo', source: join(dir, f), markdown: await read(f) });
  }
  if (samples.length === 0) samples.push({ name: 'fallback', kind: 'demo', source: 'built-in', markdown: FALLBACK_SAMPLE });
  if (files.includes(MALFORMED_DEMO)) {
    samples.push({ name: basename(MALFORMED_DEMO, '.md'), kind: 'malformed-demo', source: join(dir, MALFORMED_DEMO), markdown: await read(MALFORMED_DEMO) });
  }
  return samples;
}

function indexHtml(packs: readonly BuiltPack[]): string {
  const rows = packs.map((p) => {
    const href = escapeHtml(encodeURIComponent(`${p.name}.html`));
    const note = p.kind === 'malformed-demo' ? ' (malformed-input demo)' : '';
    const size = `${p.result.size.totalBytes.toLocaleString('en-US')} bytes, ${p.result.size.status}`;
    return `<li><a href="${href}">${escapeHtml(p.name)}</a>: ${escapeHtml(size + note)}</li>`;
  }).join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'">`
    + '<title>ClearPack STEM sample packs</title></head><body><main><h1>ClearPack STEM sample packs</h1>'
    + '<p>Each pack is one self-contained HTML file that works offline.</p>'
    + `<ul>${rows}</ul></main></body></html>\n`;
}

export async function buildSamplePacks(assets: ViewerAssets, outDir: string = PACKS_DIR): Promise<BuiltPack[]> {
  const samples = await loadSamples();
  await mkdir(outDir, { recursive: true });
  const packs: BuiltPack[] = [];
  for (const s of samples) {
    const result = exportPack(s.markdown, assets);
    const file = join(outDir, `${s.name}.html`);
    await writeFile(file, result.html, 'utf8');
    packs.push({ ...s, result, file });
  }
  await writeFile(join(outDir, 'index.html'), indexHtml(packs), 'utf8');
  return packs;
}

if (import.meta.main) {
  const packs = await buildSamplePacks(await buildViewerAssets());
  for (const p of packs) console.log(`${p.file}  ${p.result.size.totalBytes.toLocaleString('en-US')} B  ${p.result.size.status}`);
}
