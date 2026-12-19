/**
 * npm run build: viewer assets once, then every sample pack into dist/packs (the Studio arrives in Phase 4).
 * npm run dev re-runs this file through node --watch-path whenever src/ or scripts/ change.
 */
import { relative } from 'node:path';
import { buildViewerAssets } from './assets.ts';
import { buildSamplePacks, ROOT } from './packs.ts';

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
  console.log(`built ${packs.length} pack(s) with ${assets.buildId} in ${Math.round(performance.now() - t0)} ms`);
  return 0;
}

process.exitCode = await build().catch((err: unknown) => {
  console.error(`build failed: ${message(err)}`);
  return 1;
});
