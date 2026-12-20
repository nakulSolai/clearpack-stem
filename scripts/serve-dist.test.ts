import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, sep } from 'node:path';
import { resolveInDist } from './serve-dist.ts';
import { ROOT } from './packs.ts';

const DIST = join(ROOT, 'dist');

test('URL paths resolve inside dist/ only', () => {
  assert.equal(resolveInDist('/studio/'), join(DIST, 'studio', 'index.html'));
  assert.equal(resolveInDist('/packs/calculus_pset.html?x=1#s3'), join(DIST, 'packs', 'calculus_pset.html'));
  assert.equal(resolveInDist('/packs/a%20b.html'), join(DIST, 'packs', 'a b.html'));
  for (const bad of ['/../package.json', '/%2e%2e/package.json', '/studio/../../src/core/types.ts', '/..%5c..%5cpackage.json', '/%E0%A4%A', '/a%00b']) {
    const r = resolveInDist(bad);
    assert.ok(r === null || (r.startsWith(DIST + sep) && !r.includes('..')), `${bad} -> ${String(r)}`);
  }
  assert.equal(resolveInDist('/../package.json'), null);
});
