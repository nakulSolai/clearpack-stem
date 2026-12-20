/**
 * Hostile inputs every export must survive (verify:pack and tests).
 * expectWarning is set only where the pipeline is certain to report it.
 */
import type { WarningCode } from './types.ts';

export interface CorpusCase { readonly name: string; readonly markdown: string; readonly expectWarning?: WarningCode }

export const MALFORMED_CASES: readonly CorpusCase[] = [
  { name: 'unbalanced-frac', markdown: 'Simplify:\n\n$$\\frac{a+b$$\n', expectWarning: 'math-unbalanced' },
  { name: 'unsupported-environment', markdown: 'A matrix:\n\n$$\\begin{matrix}a\\end{matrix}$$\n', expectWarning: 'math-unsupported-environment' },
  { name: 'too-deep', markdown: `Nested:\n\n$$${'{'.repeat(200)}x${'}'.repeat(200)}$$\n`, expectWarning: 'math-too-deep' },
  { name: 'unclosed-display-math', markdown: 'Before.\n\n$$x + 1\n\nAfter the unclosed block.\n', expectWarning: 'md-unclosed-display-math' },
  { name: 'pasted-placeholder', markdown: 'Pasted object \uFFFC here, then real math $x+1$.\n' },
  { name: 'lone-cr', markdown: 'First line\rsecond line\r\rA new paragraph.' },
  { name: 'lone-surrogate', markdown: 'High \uD83D half and low \uDE00 half.\n' },
  { name: 'long-line', markdown: 'word '.repeat(10_000) },
  { name: 'lone-dollar', markdown: 'The lab kit costs $5 and the manual is free.\n' },
  { name: 'sqrt-missing-argument', markdown: 'Root:\n\n$$x = \\sqrt$$\n', expectWarning: 'math-missing-argument' },
  { name: 'empty', markdown: '' },
  { name: 'unclosed-card', markdown: 'Before.\n\n:::check A question with no closing line?\nThe answer.\n\nAfter.\n', expectWarning: 'md-unclosed-card' },
  { name: 'card-flood', markdown: ':::check Q $x$?\nA $\\frac{1}{2}$.\n:::\n\n'.repeat(1_500) },
  // One ~50 KB paragraph of short sentences. Linear sentence splitting exports it in about 250 ms;
  // the old per-sentence rescan of every run took over a second (pack.test.ts times a 100 KB one).
  { name: 'long-paragraph-math', markdown: 'A $x$. '.repeat(7_200) },
  // PromptClear and glossary worst cases: every word an anchor, thousands of dated bullets, ambiguous terms everywhere.
  { name: 'anchor-flood', markdown: 'by on at before until due '.repeat(7_000) },
  { name: 'bullet-flood', markdown: '\u2022 Submit part (a) by Friday, Dec 11 at 11:59 PM ET.\n'.repeat(3_500) },
  { name: 'glossary-flood', markdown: 'The word limit, the time period and the derivative of the limit. '.repeat(3_000) },
  { name: 'long-paragraph-emphasis', markdown: 'A *b* c. '.repeat(5_600) },
];

export const INJECTION_CASES: readonly CorpusCase[] = [
  { name: 'script-tag', markdown: 'Hello <script>alert(1)</script> world.\n', expectWarning: 'md-raw-html-escaped' },
  { name: 'img-onerror', markdown: 'An image: <img src=x onerror=alert(1)>\n', expectWarning: 'md-raw-html-escaped' },
  { name: 'heading-script', markdown: '# <script>alert(1)</script> Title\n\nBody text.\n', expectWarning: 'md-raw-html-escaped' },
  { name: 'script-in-math-text', markdown: 'Inline $\\text{</script>}$ is not a tag.\n' },
  { name: 'style-close', markdown: 'Text </style> more text.\n', expectWarning: 'md-raw-html-escaped' },
  { name: 'comment-open', markdown: 'Before <!-- a comment that never closes\n', expectWarning: 'md-raw-html-escaped' },
  { name: 'attribute-breakout', markdown: 'x" title="y"><svg onload=alert(1)>\n', expectWarning: 'md-raw-html-escaped' },
  { name: 'javascript-url', markdown: '[click me](javascript:alert(1)) or javascript:alert(1)\n' },
  { name: 'card-script', markdown: ':::check <script>alert(1)</script> Question?\n<img src=x onerror=alert(1)> answer\n:::\n', expectWarning: 'md-raw-html-escaped' },
];
