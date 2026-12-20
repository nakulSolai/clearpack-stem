/**
 * WCAG contrast of every theme, read straight from src/viewer/pack.css and src/studio/studio.css (the single
 * sources of the colours).
 * Text: >= 7:1 (AAA) on the page background and on the highlight (a :target sentence, an open definition, the
 * focused tree label). Non-text: focus rings and highlight outlines >= 3:1 against what they sit next to.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(new URL('../viewer/pack.css', import.meta.url), 'utf8');
const STUDIO_CSS = readFileSync(new URL('../studio/studio.css', import.meta.url), 'utf8');
const VARS = ['fg', 'bg', 'muted', 'link', 'focus', 'warn', 'mark', 'line'] as const;
type Palette = Readonly<Record<(typeof VARS)[number], string>>;

/** The declarations of the first rule whose selector is exactly `selector` (variables named --<prefix>-<name>). */
function palette(selector: string, css = CSS, prefix = 'cp'): Palette {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `no "${selector} {" block`);
  const body = css.slice(at, css.indexOf('}', at));
  const out: Record<string, string> = {};
  for (const name of VARS) {
    const m = new RegExp(`--${prefix}-${name}:\\s*(#[0-9a-fA-F]{3,6})\\b`).exec(body);
    assert.ok(m?.[1], `${selector} sets --${prefix}-${name}`);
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

test('reflow: on narrow screens a wide inline formula scrolls in its own box, and controls never exceed the column', () => {
  // Found by the Phase 5 check at 320 CSS px with 200% text: inline math pushed the page 41 px sideways.
  assert.ok(/@media \(max-width: 40em\) \{ \.cp-im \{ display: inline-block; max-width: 100%; overflow-x: auto;/.test(CSS));
  assert.ok(/button, select \{ max-width: 100%;/.test(CSS));
});

test('the system dark theme and the chosen dark theme are the same palette', () => {
  assert.deepEqual(palette('  :root:not([data-cp-theme=light])'), palette(':root[data-cp-theme=dark]'));
});

test('Spotlight Mode dims with colour, never opacity, and keeps the dimmed math at AAA', () => {
  assert.ok(/\.cp-spot math \{ color: var\(--cp-muted\); \}/.test(CSS));
  assert.ok(/\.cp-spot \.cp-hl \{ color: var\(--cp-fg\); \}/.test(CSS));
  assert.ok(!/opacity\s*:/.test(CSS), 'an opacity declaration on a parent would also dim the focused child');
});

// ── the Studio holds itself to the same bar ──
const STUDIO_THEMES: readonly (readonly [string, string])[] = [['Studio light', ':root'], ['Studio dark', '  :root']];

for (const [name, selector] of STUDIO_THEMES) {
  test(`${name}: text >= 7:1 on the page and the highlight; focus, borders and meter bars >= 3:1`, () => {
    const p = palette(selector, STUDIO_CSS, 'st');
    for (const text of ['fg', 'muted', 'link', 'warn'] as const) {
      const r = contrast(p[text], p.bg);
      assert.ok(r >= 7, `${name}: --st-${text} ${p[text]} on --st-bg ${p.bg} is ${r.toFixed(2)}:1`);
    }
    // The primary button, the drag-over box and the highlight all put text on --st-mark.
    for (const text of ['fg', 'link'] as const) {
      const r = contrast(p[text], p.mark);
      assert.ok(r >= 7, `${name}: --st-${text} ${p[text]} on --st-mark ${p.mark} is ${r.toFixed(2)}:1`);
    }
    for (const [label, a, b] of [['focus ring on the page', p.focus, p.bg], ['focus ring on the highlight', p.focus, p.mark],
      ['borders and inputs', p.line, p.bg], ['meter bar fill', p.focus, p.bg]] as const) {
      const r = contrast(a, b);
      assert.ok(r >= 3, `${name}: ${label} is ${r.toFixed(2)}:1`);
    }
  });
}

test('the Studio has no opacity tricks or external resources in its styles', () => {
  const rules = STUDIO_CSS.replace(/\/\*[\s\S]*?\*\//g, '');   // comments may mention what is banned
  assert.ok(!/opacity\s*:/.test(rules));
  assert.ok(!/url\s*\(|@import/i.test(rules));
});
