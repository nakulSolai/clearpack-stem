import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { ScanRule } from './packScan.ts';
import { scanPack } from './packScan.ts';

const sha = (s: string): string => createHash('sha256').update(s, 'utf8').digest('base64');
const JS = 'document.documentElement.setAttribute("data-cp-js","ready")';
const CSS = 'body{margin:0}';

interface PageParts { readonly js?: string; readonly css?: string; readonly csp?: string | null; readonly head?: string; readonly body?: string; readonly live?: string }
/** A minimal valid pack; each fixture changes one part. */
function page(p: PageParts = {}): string {
  const js = p.js ?? JS;
  const css = p.css ?? CSS;
  const csp = p.csp === undefined ? `default-src 'none'; script-src 'sha256-${sha(js)}'; style-src 'sha256-${sha(css)}'` : p.csp;
  const meta = csp === null ? '' : `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">${meta}<title>t</title><style>${css}</style>`
    + `<script>${js}</script>${p.head ?? ''}</head><body><main id="main">${p.body ?? ''}</main>`
    + `${p.live ?? '<div id="cp-live" aria-live="polite"></div>'}</body></html>`;
}
const rules = (html: string): ScanRule[] => scanPack(html, sha).findings.map((f) => f.rule);
function fails(rule: ScanRule, html: string): void { assert.ok(rules(html).includes(rule), `expected ${rule} in ${html}`); }
function passes(html: string): void { assert.deepEqual(scanPack(html, sha).findings, []); }

test('the baseline page is clean and counts one script and one style', () => {
  const r = scanPack(page(), sha);
  assert.deepEqual(r.findings, []);
  assert.equal(r.errorCount, 0);
  assert.equal(r.scriptCount, 1);
  assert.equal(r.styleCount, 1);
});

test('script-with-src', () => {
  fails('script-with-src', page({ head: '<SCRIPT\nSRC = "x.js"></SCRIPT>' }));
  const only = page().replace(`<script>${JS}</script>`, `<script src='https://cdn.example/a.js'></script>`);
  fails('script-with-src', only);
  passes(page({ body: '<p>&lt;script src="x.js"&gt;</p>' }));
});

test('extra-script-element', () => {
  const r = scanPack(page({ body: '<script>void 0</script>' }), sha);
  assert.ok(r.findings.some((f) => f.rule === 'extra-script-element'));
  assert.equal(r.scriptCount, 2);
  passes(page({ body: '<p>A &lt;script&gt; element.</p>' }));
});

test('link-element', () => {
  fails('link-element', page({ head: '<link rel="stylesheet" href="https://x.example/a.css">' }));
  passes(page({ body: '<p>&lt;link&gt; and links</p>' }));
});

test('css-import', () => {
  fails('css-import', page({ css: '@import "x.css";body{margin:0}' }));
  fails('css-import', page({ css: '@IMPORT url(x.css);' }));
  passes(page({ css: 'body{margin:0}.important{font-weight:700}' }));
});

test('css-url', () => {
  fails('css-url', page({ css: 'body{background:url(x.png)}' }));
  fails('css-url', page({ css: 'body{background:URL ( "x.png" )}' }));
  fails('css-url', page({ css: 'body{background:image-set("x.png" 1x)}' }));
  passes(page({ css: 'body{color:#000}.curly{margin:0}' }));
});

test('remote-resource-attr', () => {
  for (const bad of ['<img src="https://x.example/y.png" alt="">', '<a href="//evil.example">x</a>', '<a href="javascript:alert(1)">x</a>',
    '<a href=" JaVaScRiPt:alert(1)">x</a>', '<a href="&#106;avascript:alert(1)">x</a>', '<a href="other.html">x</a>',
    '<img src=http://x.example/y.png alt="">', "<video poster='https://x.example/p.png'></video>", '<img srcset="a.png 1x" alt="">',
    '<a href="\\\\evil.example">x</a>', '<a href="mailto:a@b.example">x</a>']) {
    fails('remote-resource-attr', page({ body: bad }));
  }
  passes(page({ body: '<a href="#main">top</a><img src="data:image/png;base64,AAAA" alt=""><p data-src="https://x">t</p>' }));
});

test('embedding-element', () => {
  for (const bad of ['<iframe></iframe>', '<object data="data:,x"></object>', '<embed>', '<form></form>', '<frameset></frameset>']) {
    fails('embedding-element', page({ body: bad }));
  }
  fails('embedding-element', page({ head: '<base href="#main">' }));
  fails('embedding-element', page({ head: '<meta http-equiv="Refresh" content="0">' }));
  passes(page({ body: '<p>&lt;iframe&gt; &lt;form&gt;</p>' }));
});

test('inline-handler', () => {
  for (const bad of ['<img src="data:," onerror="x()" alt="">', '<div ONCLICK=x>t</div>', '<svg onload=alert(1)></svg>', "<p onmouseover='x'>t</p>"]) {
    fails('inline-handler', page({ body: bad }));
  }
  passes(page({ body: '<p data-onload="x" aria-label="onclick=x">onerror=alert(1)</p>' }));
});

test('style-attribute', () => {
  fails('style-attribute', page({ body: '<p style="color:red">t</p>' }));
  fails('style-attribute', page({ body: '<p STYLE=color:red>t</p>' }));
  passes(page({ body: '<p class="style" data-style="x">style="color:red"</p>' }));
});

test('missing-csp', () => {
  fails('missing-csp', page({ csp: null }));
  fails('missing-csp', page({ csp: `script-src 'sha256-${sha(JS)}'; style-src 'sha256-${sha(CSS)}'` }));
  const late = page().replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
  const lateMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${sha(JS)}'; style-src 'sha256-${sha(CSS)}'">`;
  fails('missing-csp', late.replace('</head>', `${lateMeta}</head>`));
  fails('missing-csp', late.replace('<main id="main">', `<main id="main">${lateMeta}`));
  passes(page({ csp: `DEFAULT-SRC 'NONE'; script-src 'sha256-${sha(JS)}'; style-src 'sha256-${sha(CSS)}'` }));
});

test('csp-hash-mismatch', () => {
  fails('csp-hash-mismatch', page({ csp: `default-src 'none'; script-src 'sha256-${sha('other')}'; style-src 'sha256-${sha(CSS)}'` }));
  fails('csp-hash-mismatch', page({ csp: `default-src 'none'; script-src 'sha256-${sha(JS)}'; style-src 'sha256-${sha('other')}'` }));
  fails('csp-hash-mismatch', page({ csp: `default-src 'none'; style-src 'sha256-${sha(CSS)}'` }));
  const broken = scanPack(page(), () => { throw new Error('hash failed'); });
  assert.ok(broken.findings.some((f) => f.rule === 'csp-hash-mismatch'));
  // Without a hash function the check is skipped.
  assert.deepEqual(scanPack(page({ csp: `default-src 'none'; script-src 'sha256-AAAA'` })).findings, []);
  passes(page());
});

test('duplicate-id', () => {
  fails('duplicate-id', page({ body: '<p id="x">a</p><p id=\'x\'>b</p>' }));
  fails('duplicate-id', page({ body: '<p id="main">a</p>' }));
  passes(page({ body: '<p id="x">a</p><p id="X">b</p>' }));
});

test('dangling-idref', () => {
  for (const bad of ['<a href="#nope">x</a>', '<button aria-controls="x missing">b</button><p id="x">t</p>',
    '<label for="z">l</label>', '<div aria-labelledby="q">t</div>', '<div aria-describedby="  r  ">t</div>']) {
    fails('dangling-idref', page({ body: bad }));
  }
  passes(page({ body: '<a href="#t">x</a><button aria-controls="t u">b</button><label for="u">l</label>'
    + '<div aria-labelledby="t" aria-describedby="u">d</div><p id="t">t</p><input id="u"><a href="#">top</a>' }));
});

test('math-not-hidden', () => {
  fails('math-not-hidden', page({ body: '<math><mi>x</mi></math>' }));
  fails('math-not-hidden', page({ body: '<math aria-hidden="false"><mi>x</mi></math>' }));
  passes(page({ body: '<math display="block" aria-hidden="true"><mi>x</mi></math><MATH ARIA-HIDDEN=TRUE><mi>y</mi></MATH>' }));
});

test('live-region-count', () => {
  fails('live-region-count', page({ live: '' }));
  fails('live-region-count', page({ body: '<div id="cp-live"></div>' }));
  passes(page());
});

test('tree-tabstop', () => {
  const tree = (items: string): string => `<ul role="tree" aria-label="Equation 1">${items}</ul>`;
  const item = (id: string, tabindex: string, children = ''): string =>
    `<li role="treeitem" id="${id}" aria-labelledby="${id}-l" tabindex="${tabindex}"><span id="${id}-l">${id}</span>${children}</li>`;
  fails('tree-tabstop', page({ body: tree(item('m1', '-1')) }));
  fails('tree-tabstop', page({ body: tree(item('m1', '0') + item('m2', '0')) }));
  fails('tree-tabstop', page({ body: tree(item('m1', '0', `<ul role="group">${item('m1-0', '0')}</ul>`)) }));
  passes(page({ body: tree(item('m1', '0', `<ul role="group">${item('m1-0', '-1')}${item('m1-1', '-1')}</ul>`))
    + tree(item('m2', '-1', `<ul role="group">${item('m2-0', ' 0')}</ul>`)) }));
});

test('treeitem-label', () => {
  const wrap = (li: string): string => `<ul role="tree"><li id="t0" tabindex="0">x</li>${li}</ul>`;
  fails('treeitem-label', page({ body: wrap('<li role="treeitem" id="m1">x</li>') }));
  fails('treeitem-label', page({ body: wrap('<li role="treeitem" id="m1" aria-labelledby="other"><span id="other">x</span></li>') }));
  fails('treeitem-label', page({ body: wrap('<li role="treeitem" id="m1" aria-labelledby="m1-l">x</li>') }));
  fails('treeitem-label', page({ body: wrap('<li role="treeitem" aria-labelledby="-l"><span id="-l">x</span></li>') }));
  passes(page({ body: wrap('<li role="treeitem" id="m1" aria-labelledby="m1-l"><span id="m1-l">x</span></li>') }));
});

test('comments and raw text hide markup, exactly as in a browser', () => {
  passes(page({ body: '<!-- <iframe src="https://x"></iframe> --><p>t</p><!--><p>after empty comment</p>' }));
  passes(page({ js: 'var s="<iframe src=https://x>";' }));
  passes(page({ body: '<textarea id="ta"><img src=https://x onerror=y></textarea>' }));
  fails('embedding-element', page({ body: '<!-- x --><iframe></iframe>' }));
});

test('findings carry offsets and excerpts in document order', () => {
  const html = page({ body: '<p style="a">t</p><iframe></iframe>' });
  const f = scanPack(html, sha).findings;
  assert.deepEqual(f.map((x) => x.rule), ['style-attribute', 'embedding-element']);
  assert.equal(f[0]?.offset, html.indexOf('<p style'));
  assert.ok(f[1]?.excerpt.startsWith('<iframe>'));
  assert.ok(f.every((x) => x.severity === 'error'));
});

test('scanPack is total on hostile and malformed input', () => {
  let seed = 42;
  const rand = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed % n; };
  const alphabet = ['<', '>', '/', '"', "'", '=', ' ', '\n', '!', '-', '&', '#', ';', 'a', 'id', 'script', 'style', 'role', 'tree',
    'math', 'on', 'x', '\u00a0', '\uD800', 'tabindex', '0', 'href', '<!--', '-->', '</script', 'meta'];
  for (let i = 0; i < 2000; i++) {
    let s = '';
    const len = rand(60);
    for (let j = 0; j < len; j++) s += alphabet[rand(alphabet.length)];
    const r = scanPack(s, sha);
    assert.equal(r.errorCount, r.findings.length);
  }
  for (const odd of ['', '<', '<a', '<a b', '<a b=', '<a b="', '</', '<!', '<!--', '<script>', '<style', '<<<>>>', '<a\u00a0b=c>']) {
    assert.doesNotThrow(() => scanPack(odd, sha));
  }
  assert.doesNotThrow(() => scanPack(undefined as unknown as string));
});
