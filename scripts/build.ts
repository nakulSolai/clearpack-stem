/**
 * npm run build: viewer assets once, every sample pack into dist/packs, then the single-file Studio into
 * dist/studio/index.html (it bakes in the same assets, so its downloads match these packs byte for byte).
 * npm run dev re-runs this file through node --watch-path whenever src/ or scripts/ change.
 */
import { relative } from 'node:path';
import { buildViewerAssets } from './assets.ts';
import { buildSamplePacks, ROOT } from './packs.ts';
import { buildStudio } from './studio.ts';

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

async function build(): Promise<number> {
  const t0 = performance.now();
  const assets = await buildViewerAssets();
  const packs = await buildSamplePacks(assets);
  for (const p of packs) {
    const { totalBytes, status } = p.result.size;
    const warned = p.result.warnings.filter((w) => w.severity === 'warning').length;
    console.log(`${relative(ROOT, p.file)}  ${totalBytes.toLocaleString('en-US')} B  ${status}  ${warned} warning(s)`);
  }
  const studio = await buildStudio(assets);
  console.log(`${relative(ROOT, studio.file)}  ${studio.bytes.toLocaleString('en-US')} B  (script ${studio.jsBytes.toLocaleString('en-US')} B, style ${studio.cssBytes.toLocaleString('en-US')} B)`);
  console.log(`built ${packs.length} pack(s) and the Studio with ${assets.buildId} in ${Math.round(performance.now() - t0)} ms`);
  return 0;
}

process.exitCode = await build().catch((err: unknown) => {
  console.error(`build failed: ${message(err)}`);
  return 1;
});
