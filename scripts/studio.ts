/**
 * Builds the single-file Studio, dist/studio/index.html: src/studio/index.html with its one script and one style
 * inlined byte-exact and pinned by a hash CSP. The viewer assets and the four demo samples are baked into the
 * script, so the Studio compiles packs with the same bytes as `npm run build` and needs no network at all.
 *
 * The preview is a srcdoc iframe, and a srcdoc document inherits this page's CSP, so the Studio's policy also
 * allows the viewer's own script and style hashes (and nothing else).
 */
import * as esbuild from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ViewerAssets } from '../src/core/types.ts';
import { scanPack } from '../src/core/packScan.ts';
import { sha256Base64 } from './assets.ts';
import { loadSamples, ROOT } from './packs.ts';

export const STUDIO_DIR = join(ROOT, 'dist', 'studio');
const ENTRY = 'src/studio/main.ts';
const CSS = 'src/studio/studio.css';
const TEMPLATE = 'src/studio/index.html';

/** Sample buttons, in this order, with plain labels. */
const SAMPLE_LABELS: readonly (readonly [string, string])[] = [
  ['calculus_pset', 'Calculus problem set'], ['physics_lab', 'Physics lab'], ['oer_chapter', 'Textbook section with self-checks'],
  ['broken_math', 'Broken math (warnings demo)'],
];

/**
 * The author's own measured course page (docs/evidence/baseline.json), shown in the Studio as an editable example.
 * Absent file: no example (nothing is invented). Present but malformed: the build fails loudly.
 */
async function readExample(): Promise<{ label: string; url: string; bytes: string; measuredOn: string; method: string } | null> {
  let raw: string;
  try {
    raw = await readFile(join(ROOT, 'docs', 'evidence', 'baseline.json'), 'utf8');
  } catch {
    return null;
  }
  const b = JSON.parse(raw) as Record<string, unknown>;
  const str = (k: string): string => {
    const v = b[k];
    if (typeof v !== 'string' && typeof v !== 'number') throw new Error(`docs/evidence/baseline.json: "${k}" is missing`);
    return String(v);
  };
  return { label: str('label'), url: str('url'), bytes: str('bytes'), measuredOn: str('measuredOn'), method: str('method') };
}

export interface BuiltStudio { readonly file: string; readonly bytes: number; readonly jsBytes: number; readonly cssBytes: number }

export async function buildStudio(assets: ViewerAssets): Promise<BuiltStudio> {
  const samples = await loadSamples();
  const baked = SAMPLE_LABELS.flatMap(([name, label]) => {
    const s = samples.find((x) => x.name === name);
    return s ? [{ name, label, markdown: s.markdown }] : [];
  });
  if (baked.length !== SAMPLE_LABELS.length) throw new Error(`studio: expected ${SAMPLE_LABELS.length} samples, found ${baked.length}`);
  const example = await readExample();
  const data = { example, assets: { js: assets.js, css: assets.css, jsSha256: assets.jsSha256, cssSha256: assets.cssSha256, buildId: assets.buildId }, samples: baked };

  const [bundle, cssSource, template] = await Promise.all([
    esbuild.build({
      absWorkingDir: ROOT, entryPoints: [ENTRY], bundle: true, minify: true, format: 'iife', target: 'es2020',
      write: false, legalComments: 'none', logLevel: 'silent', charset: 'utf8',
      define: { __CP_STUDIO_DATA__: JSON.stringify(data) },
    }),
    readFile(join(ROOT, CSS), 'utf8'),
    readFile(join(ROOT, TEMPLATE), 'utf8'),
  ]);
  const css = (await esbuild.transform(cssSource, { loader: 'css', minify: true, legalComments: 'none', logLevel: 'silent' })).code.trimEnd();
  // The core's own checks contain the string "<!--" (in a regex and a string literal). Inside an inline <script> the
  // HTML parser treats it specially, so write it as \x3C!-- : the same characters at runtime, invisible to the parser.
  const js = (bundle.outputFiles[0]?.text ?? '').trimEnd().replace(/<!--/g, '\\x3C!--');
  if (js === '') throw new Error(`studio: esbuild produced no output for ${ENTRY}`);
  if (/<\/script|<!--/i.test(js)) throw new Error('studio: the bundle contains "</script" or "<!--" and cannot be inlined safely');
  if (/<\/style/i.test(css)) throw new Error(`studio: ${CSS} contains "</style"`);

  const csp = `default-src 'none'; script-src 'sha256-${sha256Base64(js)}' 'sha256-${assets.jsSha256}'; `
    + `style-src 'sha256-${sha256Base64(css)}' 'sha256-${assets.cssSha256}'; img-src data:; base-uri 'none'; form-action 'none'`;
  const fill = (s: string, token: string, value: string): string => {
    const parts = s.split(token);
    if (parts.length !== 2) throw new Error(`studio: ${TEMPLATE} must contain ${token} exactly once`);
    return parts.join(value);
  };
  const html = fill(fill(fill(template, '__CP_CSP__', csp), '__CP_CSS__', css), '__CP_JS__', js);

  // The same static check as the meter: no tag may reach outside the file.
  const external = scanPack(html).findings.filter((f) => ['script-with-src', 'link-element', 'css-import', 'css-url', 'remote-resource-attr'].includes(f.rule));
  if (external.length > 0) throw new Error(`studio: external reference: ${external[0]?.rule} at ${external[0]?.offset}`);

  await mkdir(STUDIO_DIR, { recursive: true });
  const file = join(STUDIO_DIR, 'index.html');
  await writeFile(file, html, 'utf8');
  return { file, bytes: Buffer.byteLength(html, 'utf8'), jsBytes: Buffer.byteLength(js, 'utf8'), cssBytes: Buffer.byteLength(css, 'utf8') };
}
