/**
 * Builds the viewer runtime JS and pack CSS once, in memory, with the CSP hashes of the exact
 * strings that get inlined. The Studio build and verify:pack both use this, so their bytes match.
 */
import * as esbuild from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ViewerAssets } from '../src/core/types.ts';

export interface BuiltViewerAssets extends ViewerAssets { readonly inputs: readonly string[] }   // esbuild metafile -> watchFiles

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RUNTIME_ENTRY = 'src/viewer/runtime.ts';
const CSS_ENTRY = 'src/viewer/pack.css';

export function sha256Base64(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('base64');
}

export async function buildViewerAssets(): Promise<BuiltViewerAssets> {
  const [bundle, cssSource, pkgJson] = await Promise.all([
    esbuild.build({
      absWorkingDir: ROOT, entryPoints: [RUNTIME_ENTRY], bundle: true, minify: true, format: 'iife',
      target: 'es2020', write: false, metafile: true, legalComments: 'none', logLevel: 'silent',
    }),
    readFile(join(ROOT, CSS_ENTRY), 'utf8'),
    readFile(join(ROOT, 'package.json'), 'utf8'),
  ]);
  const cssResult = await esbuild.transform(cssSource, {
    loader: 'css', minify: true, legalComments: 'none', sourcefile: CSS_ENTRY, logLevel: 'silent',
  });
  const js = (bundle.outputFiles[0]?.text ?? '').trimEnd();
  const css = cssResult.code.trimEnd();
  if (js === '') throw new Error(`esbuild produced no output for ${RUNTIME_ENTRY}`);
  if (/<\/script|<!--/i.test(js)) throw new Error(`${RUNTIME_ENTRY} bundles to text containing "</script" or "<!--", which cannot be inlined safely`);
  if (/<\/style/i.test(css)) throw new Error(`${CSS_ENTRY} contains "</style", which cannot be inlined safely`);
  const { version } = JSON.parse(pkgJson) as { version?: unknown };
  return {
    js,
    css,
    jsSha256: sha256Base64(js),
    cssSha256: sha256Base64(css),
    buildId: `clearpack ${String(version)} / esbuild ${esbuild.version}`,
    inputs: [...Object.keys(bundle.metafile.inputs), CSS_ENTRY],
  };
}
