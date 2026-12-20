import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown } from './markdown.ts';
import { lineOf } from './text.ts';
import type { MdBlock, MdParseResult, MdRun, RawMath } from './types.ts';

/** Styled segments, adjacent runs of the same style merged: "B:" strong, "I:" em, "BI:" both, "-:" plain; math as $…$. */
function seg(runs: readonly MdRun[]): string[] {
  const out: { flags: string; text: string }[] = [];
  for (const r of runs) {
    const flags = (r.strong ? 'B' : '') + (r.em ? 'I' : '') || '-';
    const text = r.kind === 'text' ? r.text : `$${r.math.source}$`;
    const last = out[out.length - 1];
    if (last && last.flags === flags) last.text += text;
    else out.push({ flags, text });
  }
  return out.map((o) => `${o.flags}:${o.text}`);
}
const plain = (runs: readonly MdRun[]): string => runs.map((r) => (r.kind === 'text' ? r.text : `$${r.math.source}$`)).join('');
const kinds = (r: MdParseResult): string[] => r.blocks.map((b) => b.kind);
const runsOf = (b: MdBlock | undefined): readonly MdRun[] => (b && (b.kind === 'heading' || b.kind === 'paragraph') ? b.runs : []);
const maths = (runs: readonly MdRun[]): RawMath[] => runs.flatMap((r) => (r.kind === 'math' ? [r.math] : []));
function block<K extends MdBlock['kind']>(r: MdParseResult, i: number, kind: K): Extract<MdBlock, { kind: K }> {
  const b = r.blocks[i];
  assert.equal(b?.kind, kind, `block ${i}`);
  return b as Extract<MdBlock, { kind: K }>;
}

/** Every span indexes `source`; text runs satisfy text[i] === source[src + i] (a join space may stand for a line break). */
function checkInvariants(source: string, r: MdParseResult): void {
  const ws = (c: string | undefined): boolean => c !== undefined && /\s/.test(c);
  const checkMath = (m: RawMath): void => {
    assert.ok(m.span.start >= 0 && m.span.start < m.span.end && m.span.end <= source.length, 'math span');
    assert.equal(source.slice(m.span.start, m.span.end), m.source);
  };
  const checkRuns = (runs: readonly MdRun[], start: number, end: number): void => {
    for (const run of runs) {
      assert.ok(run.src >= start && run.src < end, 'run src inside its block');
      if (run.kind === 'math') {
        assert.equal(source[run.src], '$');
        checkMath(run.math);
        assert.equal(run.math.display, false);
        assert.ok(run.math.span.end <= end);
        continue;
      }
      assert.ok(run.text.length > 0 && run.src + run.text.length <= end, 'text run inside its block');
      for (let i = 0; i < run.text.length; i++) {
        const c: string | undefined = source[run.src + i];
        assert.ok(c === run.text[i] || (run.text[i] === ' ' && ws(c)), `run ${JSON.stringify(run.text)} char ${i}`);
      }
    }
  };
  let prevEnd = 0;
  for (const b of r.blocks) {
    assert.ok(b.span.start >= prevEnd && b.span.start < b.span.end && b.span.end <= source.length, 'block spans ordered');
    assert.ok(!ws(source[b.span.start]) && !ws(source[b.span.end - 1]), 'block span trimmed');
    prevEnd = b.span.end;
    if (b.kind === 'math') {
      checkMath(b.math);
      assert.equal(b.math.display, true);
      assert.equal(source.slice(b.span.start, b.span.start + 2), '$$');
      assert.equal(source.slice(b.span.end - 2, b.span.end), '$$');
    } else if (b.kind === 'heading' || b.kind === 'paragraph') {
      checkRuns(b.runs, b.span.start, b.span.end);
    } else if (b.kind === 'list') {
      let itemEnd = b.span.start;
      for (const item of b.items) {
        assert.ok(item.span.start >= itemEnd && item.span.start < item.span.end && item.span.end <= b.span.end, 'item spans');
        itemEnd = item.span.end;
        checkRuns(item.runs, item.span.start, item.span.end);
      }
    }
  }
  for (const w of r.warnings) {
    assert.ok(w.span && w.span.start >= 0 && w.span.start <= w.span.end && w.span.end <= source.length, 'warning span');
    assert.equal(w.line, lineOf(source, w.span.start));
    assert.equal(w.mathId, null);
    assert.ok(w.message.length > 0);
  }
}

function parse(source: string): MdParseResult {
  const r = parseMarkdown(source);
  checkInvariants(source, r);
  return r;
}

test('ATX headings: levels 1-6, closing hashes stripped, a space required', () => {
  const src = '# One\n## Two ##\n###### Six\n####### Seven\n#hashtag\n#\n  ### Indented ###   \n# C\\# rocks #\n    # four spaces';
  const r = parse(src);
  assert.deepEqual(kinds(r), ['heading', 'heading', 'heading', 'paragraph', 'heading', 'heading', 'paragraph']);
  const levels = r.blocks.flatMap((b) => (b.kind === 'heading' ? [b.level] : []));
  assert.deepEqual(levels, [1, 2, 6, 3, 1]);
  assert.deepEqual(r.blocks.map((b) => plain(runsOf(b))), ['One', 'Two', 'Six', '####### Seven #hashtag', 'Indented', 'C# rocks', '# four spaces']);
  const two = block(r, 1, 'heading');
  assert.equal(src.slice(two.span.start, two.span.end), '## Two ##');
  assert.equal(block(r, 4, 'heading').runs[0]?.src, src.indexOf('Indented'));
  assert.deepEqual(r.warnings, []);
});

test('paragraphs join lines with one space, split on blank lines, keep exact run offsets', () => {
  const src = 'first line\n   second *line*  \n\n\nthird';
  const r = parse(src);
  assert.deepEqual(kinds(r), ['paragraph', 'paragraph']);
  const p = block(r, 0, 'paragraph');
  assert.deepEqual(seg(p.runs), ['-:first line second ', 'I:line']);
  assert.deepEqual(p.runs.map((x) => x.src), [0, 14, 22]); // cut where indentation was skipped
  assert.deepEqual(p.span, { start: 0, end: 27 });
  assert.equal(plain(block(r, 1, 'paragraph').runs), 'third');
});

test('lists: bullets, ordered start, continuation lines, nested markers as text, blank-line merging', () => {
  const src = [
    '- one', '  more of one', '* two', '+ three', '    - nested stays text', '', '- four after blank', '',
    '1. first', '2) second', '', '7. seven', '8. eight',
  ].join('\n');
  const r = parse(src);
  assert.deepEqual(kinds(r), ['list', 'list']);
  const ul = block(r, 0, 'list');
  assert.equal(ul.ordered, false);
  assert.deepEqual(ul.items.map((it) => plain(it.runs)), ['one more of one', 'two', 'three - nested stays text', 'four after blank']);
  assert.equal(src.slice(ul.items[0]!.span.start, ul.items[0]!.span.end), '- one\n  more of one');
  const ol = block(r, 1, 'list');
  assert.equal(ol.ordered, true);
  assert.equal(ol.start, 1);
  assert.deepEqual(ol.items.map((it) => plain(it.runs)), ['first', 'second', 'seven', 'eight']);

  const started = block(parse('3. three\n4. four'), 0, 'list');
  assert.equal(started.start, 3);
  assert.deepEqual(started.items.map((it) => plain(it.runs)), ['three', 'four']);
});

test('lists: what starts and ends them', () => {
  assert.deepEqual(kinds(parse('Do this:\n- a\n- b')), ['paragraph', 'list']);
  assert.deepEqual(kinds(parse('Steps:\n1. go')), ['paragraph', 'list']);
  assert.deepEqual(kinds(parse('The year was\n2026. Then it ended.')), ['paragraph']); // only "1." interrupts
  assert.deepEqual(kinds(parse('-5 degrees\n-not a marker')), ['paragraph']);
  assert.deepEqual(kinds(parse('- a\n# H')), ['list', 'heading']);
  assert.deepEqual(kinds(parse('- a\n1. b')), ['list', 'list']);
  assert.deepEqual(kinds(parse('- a\n\nafter')), ['list', 'paragraph']);
  assert.deepEqual(kinds(parse('- a\n$$\nx\n$$')), ['list', 'math']);
  const lazy = block(parse('- item one\nlazy continuation'), 0, 'list');
  assert.deepEqual(lazy.items.map((it) => plain(it.runs)), ['item one lazy continuation']);
  const inItem = block(parse('1. Solve\n   $$x^2 = 4$$'), 0, 'list');
  assert.deepEqual(inItem.items.map((it) => plain(it.runs)), ['Solve $x^2 = 4$']);
});

test('lists: bullet glyphs pasted from Word, PDFs and web pages start items', () => {
  const r = parseMarkdown('\u2022 One\n\u25AA Two\n\u25CF Three\n\nAfter.\n');
  assert.deepEqual(r.blocks.map((b) => b.kind), ['list', 'paragraph']);
  const list = r.blocks[0];
  assert.equal(list?.kind === 'list' && list.items.map((it) => seg(it.runs).join('')).join('|'), '-:One|-:Two|-:Three');
  assert.equal(parseMarkdown('Price \u2022 not a list\n').blocks[0]?.kind, 'paragraph', 'a glyph mid-line is text');
});

test('thematic breaks', () => {
  assert.deepEqual(kinds(parse('---\n***\n* * *\n___\n--\n- - -')), ['rule', 'rule', 'rule', 'rule', 'paragraph', 'rule']);
  assert.deepEqual(kinds(parse('text\n---')), ['paragraph', 'rule']); // no setext headings
});

test('display math: multi-line, single-line, content on delimiter lines; source equals its span', () => {
  const src = '$$\nx = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}\n$$\n\n$$E = mc^2$$\n\n$$ a +\n  b $$\nText after\n\nIntro line\n$$\ny=1\n$$';
  const r = parse(src);
  assert.deepEqual(kinds(r), ['math', 'math', 'math', 'paragraph', 'paragraph', 'math']);
  const sources = r.blocks.flatMap((b) => (b.kind === 'math' ? [b.math.source] : []));
  assert.deepEqual(sources, ['x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}', 'E = mc^2', 'a +\n  b', 'y=1']);
  const first = block(r, 0, 'math');
  assert.equal(src.slice(first.span.start, first.span.end), '$$\nx = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}\n$$');
  assert.deepEqual(r.warnings, []);
});

test('$$…$$ inside a paragraph line is inline math; empty display math stays text', () => {
  const r = parse('where $$x^2$$ is the square\n\n$$a$$ and $$b$$\n\n$$\n$$');
  assert.deepEqual(kinds(r), ['paragraph', 'paragraph', 'paragraph']);
  assert.deepEqual(seg(block(r, 0, 'paragraph').runs), ['-:where $x^2$ is the square']);
  assert.deepEqual(maths(block(r, 1, 'paragraph').runs).map((m) => m.source), ['a', 'b']);
  assert.equal(plain(block(r, 2, 'paragraph').runs), '$$ $$');
  assert.deepEqual(r.warnings, []);
});

test('unclosed display math keeps the raw lines as a paragraph and warns', () => {
  const src = 'Intro.\n\n$$\n\\frac{a}{b} \\* c_1 *x*\n\nNext paragraph.';
  const r = parse(src);
  assert.deepEqual(kinds(r), ['paragraph', 'paragraph', 'paragraph']);
  const raw = block(r, 1, 'paragraph');
  assert.deepEqual(seg(raw.runs), ['-:$$ \\frac{a}{b} \\* c_1 *x*']); // no escapes, no emphasis: the author's LaTeX verbatim
  assert.equal(r.warnings.length, 1);
  const w = r.warnings[0]!;
  assert.equal(w.code, 'md-unclosed-display-math');
  assert.equal(w.severity, 'warning');
  assert.equal(w.line, 3);
  assert.equal(src.slice(w.span!.start, w.span!.end), '$$');
  assert.equal(plain(block(r, 2, 'paragraph').runs), 'Next paragraph.');

  const eof = parse('$$ x + 1');
  assert.deepEqual(kinds(eof), ['paragraph']);
  assert.equal(eof.warnings[0]?.code, 'md-unclosed-display-math');
});

test('emphasis: ** __ * _ , nesting, flanking and intraword rules', () => {
  const p = (s: string): string[] => seg(runsOf(parse(s).blocks[0]));
  assert.deepEqual(p('**bold** and __also__, *em* and _em_.'), ['B:bold', '-: and ', 'B:also', '-:, ', 'I:em', '-: and ', 'I:em', '-:.']);
  assert.deepEqual(p('***both*** **outer *inner* outer**'), ['BI:both', '-: ', 'B:outer ', 'BI:inner', 'B: outer']);
  assert.deepEqual(p('*a **b** c*'), ['I:a ', 'BI:b', 'I: c']);
  assert.deepEqual(p('a * b * c and 2 * 3 = 6'), ['-:a * b * c and 2 * 3 = 6']); // openers need a non-space after
  assert.deepEqual(p('un*frigging*believable'), ['-:un', 'I:frigging', '-:believable']); // intraword * is allowed
  assert.deepEqual(p('snake_case_name and _x_'), ['-:snake_case_name and ', 'I:x']); // intraword _ is not
  assert.deepEqual(p('**not closed'), ['-:**not closed']);
  assert.deepEqual(p('**a*'), ['-:*', 'I:a']);
  assert.deepEqual(p('**Due:** Friday'), ['B:Due:', '-: Friday']);
});

test('inline math follows the pandoc dollar rule', () => {
  const p = (s: string): MdRun[] => [...runsOf(parse(s).blocks[0])];
  assert.deepEqual(seg(p('It costs $5 and $10 today.')), ['-:It costs $5 and $10 today.']);
  assert.deepEqual(maths(p('It costs $5 and $10 today.')), []);
  assert.deepEqual(maths(p('Let $x$ be $y^2$.')).map((m) => m.source), ['x', 'y^2']);
  assert.deepEqual(maths(p('$ x$ and $x $ and $3$5')), []); // space after opener, space before closer, digit after closer
  const r = p('$a*b*c$ and *$x$*');
  assert.deepEqual(seg(r), ['-:$a*b*c$ and ', 'I:$x$']); // no emphasis inside math
  assert.deepEqual(seg(p('price \\$5 and $x$')), ['-:price $5 and $x$']);
  assert.deepEqual(maths(p('$a\\$b$')).map((m) => m.source), ['a\\$b']); // \$ does not close math
  assert.deepEqual(maths(p('**$E=mc^2$**')).length, 1);
  assert.equal(p('**$E=mc^2$**')[0]?.strong, true);
});

test('inline math may cross a line join; its source is the raw input slice', () => {
  const src = 'Let $a +\n   b$ hold.';
  const r = parse(src);
  const m = maths(runsOf(r.blocks[0]))[0]!;
  assert.equal(m.source, 'a +\n   b');
  assert.equal(src.slice(m.span.start, m.span.end), m.source);
  const run = runsOf(r.blocks[0]).find((x) => x.kind === 'math')!;
  assert.equal(run.src, src.indexOf('$'));
});

test('backslash escapes produce the literal character', () => {
  const r = parse('\\$ \\* \\_ \\\\ \\# \\[ \\] \\` \\a');
  assert.deepEqual(seg(runsOf(r.blocks[0])), ['-:$ * _ \\ # [ ] ` \\a']);
  assert.deepEqual(seg(runsOf(parse('\\*\\*not bold\\*\\*').blocks[0])), ['-:**not bold**']);
  const markers = parse('\\# not heading\n\n\\- not list\n\n1\\. not list');
  assert.deepEqual(kinds(markers), ['paragraph', 'paragraph', 'paragraph']);
  assert.deepEqual(markers.blocks.map((b) => plain(runsOf(b))), ['# not heading', '- not list', '1. not list']);
});

test('links, code, tables and quotes stay literal text', () => {
  const src = 'See [notes](http://x.test) and `code` here.\n\n> quoted\n\n| a | b |\n|---|---|';
  const r = parse(src);
  assert.deepEqual(r.blocks.map((b) => plain(runsOf(b))), ['See [notes](http://x.test) and `code` here.', '> quoted', '| a | b | |---|---|']);
  assert.deepEqual(r.warnings, []);
});

test('raw HTML-looking text stays literal with one info warning per block', () => {
  const src = '<b>bold</b> and <i>x</i>\n\nPlain a < b text\n\n- item </div>\n- <script>alert(1)</script>\n\nMath $a<b$ only';
  const r = parse(src);
  assert.equal(plain(runsOf(r.blocks[0])), '<b>bold</b> and <i>x</i>');
  assert.deepEqual(r.warnings.map((w) => [w.code, w.severity, w.line]), [['md-raw-html-escaped', 'info', 1], ['md-raw-html-escaped', 'info', 5]]);
  assert.equal(src.slice(r.warnings[0]!.span!.start, r.warnings[0]!.span!.end), '<b');
  assert.equal(src.slice(r.warnings[1]!.span!.start, r.warnings[1]!.span!.end), '</');
  const inj = parse('<img src=x onerror=alert(1)>\n\n</style><script>x</script>');
  assert.equal(inj.warnings.filter((w) => w.code === 'md-raw-html-escaped').length, 2);
});

test('empty, whitespace-only and non-string input', () => {
  assert.deepEqual(parseMarkdown(''), { blocks: [], warnings: [] });
  assert.deepEqual(parseMarkdown(' \n\t\n  '), { blocks: [], warnings: [] });
  assert.deepEqual(parseMarkdown(undefined as unknown as string), { blocks: [], warnings: [] });
});

test('an internal error falls back to one raw paragraph plus md-unsupported-syntax', () => {
  const original = String.prototype.split;
  String.prototype.split = (() => { throw new Error('boom'); }) as typeof original;
  let r: MdParseResult;
  try {
    r = parseMarkdown('  # Hi *there*\n');
  } finally {
    String.prototype.split = original;
  }
  assert.deepEqual(r.blocks, [{ kind: 'paragraph', span: { start: 2, end: 14 }, runs: [{ kind: 'text', text: '# Hi *there*', strong: false, em: false, src: 2 }] }]);
  assert.deepEqual(r.warnings.map((w) => [w.code, w.severity, w.line]), [['md-unsupported-syntax', 'warning', 1]]);
});

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('never throws: 1000 seeded random inputs keep every span invariant', () => {
  const tokens = ['a', 'b', 'X', '1', '9', ' ', ' ', '  ', '\n', '\n', '\n\n', '\t', '#', '## ', '- ', '* ', '1. ', '2) ',
    '---', '*', '**', '_', '__', '$', '$', '$$', '\\', '<b>', '</', '{', '}', '^', '`', '[', ']', '.', '\u00A0', 'é',
    '\u{1F600}', '\uFFFD', '\\frac{a}{b}', '    '];
  const rand = mulberry32(20261219);
  for (let n = 0; n < 1000; n++) {
    let s = '';
    const len = Math.floor(rand() * 80);
    for (let k = 0; k < len; k++) s += tokens[Math.floor(rand() * tokens.length)];
    let r: MdParseResult | undefined;
    assert.doesNotThrow(() => { r = parseMarkdown(s); }, JSON.stringify(s));
    assert.ok(r && !r.warnings.some((w) => w.code === 'md-unsupported-syntax'), `fallback used for ${JSON.stringify(s)}`);
    checkInvariants(s, r);
  }
});

test('pathological 200k-character inputs stay linear', () => {
  const cases = ['$5 '.repeat(66_000), '$a '.repeat(66_000), '$a$'.repeat(66_000), '*a '.repeat(66_000), '**a '.repeat(50_000),
    '_a'.repeat(100_000), '$$ '.repeat(66_000), 'a\n'.repeat(100_000), '- a\n'.repeat(50_000), '\\'.repeat(200_000),
    '*'.repeat(100_000) + 'x', '*a'.repeat(50_000) + 'b*'.repeat(50_000), '<b'.repeat(100_000), `$$\n${'x\n'.repeat(100_000)}`];
  for (const s of cases) {
    const t0 = performance.now();
    const r = parseMarkdown(s);
    const ms = performance.now() - t0;
    assert.ok(ms < 2000, `${JSON.stringify(s.slice(0, 12))}… took ${ms.toFixed(0)} ms`);
    assert.ok(r.blocks.length > 0);
  }
});
