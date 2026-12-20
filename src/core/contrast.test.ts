/**
 * WCAG contrast of every theme, read straight from src/viewer/pack.css (the single source of the colours).
 * Text: >= 7:1 (AAA) on the page background and on the highlight (a :target sentence, an open definition, the
 * focused tree label). Non-text: focus rings and highlight outlines >= 3:1 against what they sit next to.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(new URL('../viewer/pack.css', import.meta.url), 'utf8');
const VARS = ['fg', 'bg', 'muted', 'link', 'focus', 'warn', 'mark', 'line'] as const;
type Palette = Readonly<Record<(typeof VARS)[number], string>>;

/** The declarations of the first rule whose selector is exactly `selector`. */
function palette(selector: string): Palette {
  const at = CSS.indexOf(`${selector} {`);
  assert.ok(at >= 0, `pack.css has no "${selector} {" block`);
  const body = CSS.slice(at, CSS.indexOf('}', at));
  const out: Record<string, string> = {};
  for (const name of VARS) {
    const m = new RegExp(`--cp-${name}:\\s*(#[0-9a-fA-F]{3,6})\\b`).exec(body);
    assert.ok(m?.[1], `${selector} sets --cp-${name}`);
    out[name] = m[1];
  }
  return out as Palette;
}

function luminance(hex: string): number {
  const h = hex.slice(1);
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const THEMES: readonly (readonly [string, string])[] = [
  ['light', ':root'],
  ['dark (system)', '  :root:not([data-cp-theme=light])'],
  ['dark', ':root[data-cp-theme=dark]'],
  ['contrast', ':root[data-cp-theme=contrast]'],
];

test('the contrast formula matches known WCAG values', () => {
  assert.equal(Math.round(contrast('#000', '#fff') * 100) / 100, 21);
  assert.equal(Math.round(contrast('#767676', '#fff') * 100) / 100, 4.54);
  assert.equal(contrast('#123456', '#123456'), 1);
});

for (const [name, selector] of THEMES) {
  test(`${name} theme: text >= 7:1 on the page and on the highlight`, () => {
    const p = palette(selector);
    for (const text of ['fg', 'muted', 'link', 'warn'] as const) {
      const r = contrast(p[text], p.bg);
      assert.ok(r >= 7, `${name}: --cp-${text} ${p[text]} on --cp-bg ${p.bg} is ${r.toFixed(2)}:1`);
    }
    // Inside a highlighted sentence or an open definition: body text, links (step back links) and warnings.
    for (const text of ['fg', 'link', 'warn'] as const) {
      const r = contrast(p[text], p.mark);
      assert.ok(r >= 7, `${name}: --cp-${text} ${p[text]} on --cp-mark ${p.mark} is ${r.toFixed(2)}:1`);
    }
  });

  test(`${name} theme: focus rings and highlight outlines >= 3:1`, () => {
    const p = palette(selector);
    for (const [label, against] of [['page', p.bg], ['highlight', p.mark]] as const) {
      const r = contrast(p.focus, against);
      assert.ok(r >= 3, `${name}: --cp-focus ${p.focus} next to the ${label} ${against} is ${r.toFixed(2)}:1`);
    }
    const line = contrast(p.line, p.bg);
    assert.ok(line >= 3, `${name}: --cp-line ${p.line} (tree guides, borders) on the page is ${line.toFixed(2)}:1`);
  });
}

test('the system dark theme and the chosen dark theme are the same palette', () => {
  assert.deepEqual(palette('  :root:not([data-cp-theme=light])'), palette(':root[data-cp-theme=dark]'));
});

test('Spotlight Mode dims with colour, never opacity, and keeps the dimmed math at AAA', () => {
  assert.ok(/\.cp-spot math \{ color: var\(--cp-muted\); \}/.test(CSS));
  assert.ok(/\.cp-spot \.cp-hl \{ color: var\(--cp-fg\); \}/.test(CSS));
  assert.ok(!/opacity\s*:/.test(CSS), 'an opacity declaration on a parent would also dim the focused child');
});
