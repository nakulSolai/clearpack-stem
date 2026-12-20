# ClearPack STEM — Build Plan (Phase 0, for approval)

Made 2026-12-19 ~00:45 EST from a 3-designer review (core engine / accessibility / offline pack),
a merge, and an adversarial critique (20 issues, all folded in below). Spec: `docs/CHAT_CONTEXT.md`.
Deadline **Sun Dec 20, 5:00 PM EST**; submit target **4:00 PM EST**.

> **Your decisions (Sat ~00:55 EST):** plan approval — *pending, you are reading it*.
> Pace — **pause after each phase** for your review and commit. Hosting — **yes**: public repo
> `github.com/nakulSolai/clearpack-stem` + GitHub Pages at the feature freeze, with a final OK from you
> before the push. Spec fixes — **both accepted** (one utterance per keypress; explorer on display math only).

## 1. What gets built, and the one barrier it removes
A static, zero-backend **Studio** page takes a synthetic STEM assignment written in Markdown + `$LaTeX$`
and compiles it into **one self-contained `.html` study pack** (< 100,000 bytes, works offline over `file://`).
Inside the pack:
- every display equation is a keyboard-explorable tree (**MathTree**): each part is spoken exactly once;
- jargon terms open inline plain-language definitions (keyboard, Escape closes, no hover);
- a checklist of the assignment's **actions, constraints and deadlines**, each linked both ways to its
  source sentence, with a "One step at a time" mode (**PromptClear**).

**Barrier:** heavy, screen-reader-hostile course pages hide equation structure and assignment requirements
from a STEM student with low vision, ADHD or intermittent connectivity. **Before:** a screen reader reads
`\frac{-b+\sqrt{b^2-4ac}}{2a}` as a flat string and a deadline hides in paragraph three of a multi-MB page.
**After:** a ~40–60 KB offline file where "where does the square root end?" and "what is due when?" are
directly navigable.

## 2. Toolchain (fewest possible dev dependencies; zero runtime dependencies)
`typescript@7.1.2` (native tsc, typecheck only), `esbuild@0.28.2` (bundle + minify the viewer runtime and
the single-file Studio), `@types/node@26.6.12`. Measured: 6 packages, 661 files, ~4 s install.
- Node 26 runs `.ts` directly (type stripping, verified on 26.15.0): `"type": "module"`, relative imports
  spell out `.ts`, erasable syntax only (no enums/namespaces/parameter properties).
- tsconfig flags: `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions` + `noEmit`,
  `module/moduleResolution: nodenext`, `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `isolatedModules`, `skipLibCheck`, `target es2020`.
- 3 tsconfigs on a shared base: **core** (`lib es2020`, `types []` — the purity gate: any DOM/Node/
  `TextEncoder` use in `src/core` fails typecheck, verified), **browser** (viewer + studio, + dom),
  **node** (scripts + all `*.test.ts`). Browser and core configs exclude `**/*.test.ts`.
- npm 12 blocks esbuild's postinstall; the binary still works (verified). Do not approve install scripts.
- A working prototype of `mathTree.ts` + `mathSpeech.ts` already exists from the design review: exact
  quadratic-formula speech and walk order, 5,000 fuzz inputs, 0 throws. Phase 1 ports it.

## 3. Folder layout
```
EducationalAccessibility/
├─ README.md               what it is, try it in 30 s, keyboard map, build, links, license
├─ CLAUDE.md  package.json ("type":"module", exact pins)  package-lock.json
├─ .gitignore (node_modules/, dist/)   .gitattributes (* text=auto eol=lf)
├─ tsconfig.base.json  tsconfig.core.json  tsconfig.json  tsconfig.node.json
├─ docs/
│  ├─ CHAT_CONTEXT.md  PLAN.md
│  ├─ TESTING.md        log: test | tool+version | date | result | evidence file
│  ├─ LIMITATIONS.md    eval misses, untested AT/browsers, display-math-only explorer, English only
│  ├─ CREDITS.md        Gemini (ideation), Claude (code/samples/lexicon/tests/write-up), TS, esbuild, NVDA, Lighthouse, Chrome
│  ├─ DEVPOST.md        draft: pitch, learning story (7 headings), screenshot captions + alt text
│  └─ evidence/         NVDA Speech Viewer log, screenshots, Lighthouse report, verify report
├─ src/
│  ├─ core/             PURE (purity gate). Runs in Node and in the Studio. Never shipped inside packs.
│  │  types.ts dom.ts text.ts markdown.ts segment.ts mathCommands.ts mathTree.ts mathSpeech.ts
│  │  lexicon.ts promptClear.ts pack.ts mathml.ts render.ts compiler.ts packScan.ts testdata.ts *.test.ts
│  ├─ viewer/           ships inside every pack (minified runtime ≤ 10,000 B)
│  │  runtime.ts walker.ts state.ts pack.css walker.test.ts state.test.ts
│  ├─ studio/           index.html studio.css main.ts meter.ts meter.test.ts
│  └─ samples/          calculus_pset.md physics_lab.md oer_chapter.md broken_math.md *.labels.json
│                       heldout_prompt.md (+labels, written by YOU, never used for tuning)
├─ scripts/             assets.ts build.ts verify-pack.ts eval-prompt.ts serve-dist.ts
└─ dist/                gitignored: studio/index.html (one self-contained file), packs/*.html, report.json
```

## 4. package.json scripts
| Script | Command | Purpose |
|---|---|---|
| `dev` | `node --watch-path=src --watch-path=scripts scripts/build.ts` | Rebuilds `dist/` on save; open the files over `file://` |
| `build` | `node scripts/build.ts` | Single-file `dist/studio/index.html` + the 3 sample packs |
| `typecheck` | `tsc -p tsconfig.core.json && tsc -p tsconfig.json && tsc -p tsconfig.node.json` | Purity gate + browser + node |
| `test` | `node --test --test-timeout=10000 "src/**/*.test.ts" "scripts/**/*.test.ts"` | Unit, fuzz, golden tests |
| `test:update` | same globs + `--test-update-snapshots` | Regenerate goldens (review the diff) |
| `verify:pack` | `node scripts/verify-pack.ts` | The gate below; exit 0 pass / 1 check failed / 2 infra error |
| `verify` | `npm run typecheck && npm test && npm run verify:pack` | Phase sign-off |
| `eval:prompt` | `node scripts/eval-prompt.ts` | PromptClear precision/recall: in-sample and held-out, reported separately |
| `serve:dist` | `node scripts/serve-dist.ts` | localhost for Lighthouse (`/favicon.ico` → 204) |

**verify:pack** compiles all 3 samples through the real compiler and fails if: any pack ≥ 100,000 B;
any `<script src`, `<link`, `@import`, `url(`, remote `src/srcset/href` asset, `iframe/object/embed/base/form`,
`on*=` handler; CSP hashes don't match the inlined script/style; duplicate IDs or dangling
`href="#…"`/`aria-*` references; ≠ 1 `#cp-live`; any `<math>` not `aria-hidden`; a `role=tree` without
exactly one `tabindex="0"`; any treeitem without `aria-labelledby` → its own label span; output not
deterministic; any `MALFORMED_CASES` / `INJECTION_CASES` input (`\frac{a+b`, `\begin{matrix}`, 200-deep
braces, pasted U+FFFC, lone CR, lone surrogates, `<script>`, `onerror=`, `</style>`) throws, takes > 500 ms,
or misses its expected warning. Per-part byte budgets (JS 10 KB, CSS 8 KB, shell 3 KB) print warnings only.

## 5. TypeScript interfaces (strict, erasable only)
The contract Phase 1 implements. Amendments from the critique follow the block.
```ts
// ═════════ src/core/types.ts ═════════
/** UTF-16 offsets, end-exclusive. Doc spans index the (CRLF->LF normalized) Markdown; MathNode spans index MathExpression.source. */
export interface SourceSpan { readonly start: number; readonly end: number }

// Core IDs: type prefix + 1-based document-order counter. Deterministic per input. [a-z0-9-] only.
export type BlockId = `b${number}`;
export type SentenceId = `s${number}`;
export type MathId = `m${number}`;
/** Path IDs: root = MathId; each level appends "-<childIndex>" in childrenOf() order. Parent = strip the last "-n". */
export type MathNodeId = MathId | `${MathId}-${string}`;
export type GlossaryHitId = `g${number}`;
export type PromptItemId = `p${number}`;
export type PromptStepId = `t${number}`;
/** Compiler-owned element IDs. Suffixes contain letters, so they never collide with digit-only path IDs. */
export type CompilerId = `cp-${string}` | `${MathId}-cap` | `${GlossaryHitId}-def` | `${PromptStepId}-c`;

// ── math tokens ──
export type MathTokenKind = 'number' | 'letter' | 'command' | 'op' | 'rel' | 'open' | 'close'
  | 'sup' | 'sub' | 'text' | 'env' | 'symbol' | 'eof';
export interface MathToken { readonly kind: MathTokenKind; readonly text: string; readonly span: SourceSpan }

// ── math tree ──
export type MathRole = 'root' | 'numerator' | 'denominator' | 'radicand' | 'index' | 'base' | 'subscript'
  | 'superscript' | 'lowerLimit' | 'upperLimit' | 'body' | 'differential' | 'argument' | 'operand'
  | 'term' | 'factor' | 'side' | 'operator' | 'content';
export type RowKind = 'relation' | 'sum' | 'product';
export type OpClass = 'rel' | 'add' | 'mul';
export type SignSymbol = '-' | '+' | '±' | '∓';
export type GroupDelim = 'paren' | 'bracket' | 'brace';
export type BigOpName = 'sum' | 'prod' | 'int' | 'lim';
export type FnName = 'sin' | 'cos' | 'tan' | 'sec' | 'csc' | 'cot' | 'ln' | 'log' | 'exp';
export type FallbackReason =
  | 'unknown-command' | 'unsupported-environment'                    // LOCAL leaf; rest of tree stays navigable
  | 'unbalanced' | 'unexpected-token' | 'missing-argument'           // WHOLE expression -> one fallback root
  | 'too-deep' | 'too-long' | 'internal-error';

interface MathNodeBase { readonly id: MathNodeId; readonly role: MathRole; readonly span: SourceSpan }
export interface NumberNode extends MathNodeBase { readonly kind: 'number'; readonly value: string }
export interface IdentNode extends MathNodeBase { readonly kind: 'ident'; readonly text: string; readonly spoken: string }
export interface SymbolNode extends MathNodeBase { readonly kind: 'symbol'; readonly text: string; readonly spoken: string }
export interface TextNode extends MathNodeBase { readonly kind: 'text'; readonly text: string }
/** Operator leaf; only ever a RowNode child; a navigable stop (the spec's "+"). */
export interface OperatorNode extends MathNodeBase { readonly kind: 'op'; readonly op: OpClass; readonly text: string; readonly spoken: string }
/** Flat n-ary row, >= 2 children; operands alternate with OperatorNodes (implicit products such as 4ac have none). */
export interface RowNode extends MathNodeBase { readonly kind: 'row'; readonly rowKind: RowKind; readonly children: readonly MathNode[] }
export interface SignNode extends MathNodeBase { readonly kind: 'sign'; readonly sign: SignSymbol; readonly operand: MathNode }
export interface GroupNode extends MathNodeBase { readonly kind: 'group'; readonly delim: GroupDelim; readonly content: MathNode }
export interface FracNode extends MathNodeBase { readonly kind: 'frac'; readonly num: MathNode; readonly den: MathNode }
export interface SqrtNode extends MathNodeBase { readonly kind: 'sqrt'; readonly index: MathNode | null; readonly radicand: MathNode }
export interface ScriptNode extends MathNodeBase { readonly kind: 'script'; readonly base: MathNode; readonly sub: MathNode | null; readonly sup: MathNode | null }
export interface BigOpNode extends MathNodeBase {
  readonly kind: 'bigop'; readonly op: BigOpName;
  readonly lower: MathNode | null; readonly upper: MathNode | null;
  readonly body: MathNode | null; readonly differential: IdentNode | null;
}
export interface FnNode extends MathNodeBase { readonly kind: 'fn'; readonly name: FnName; readonly sup: MathNode | null; readonly arg: MathNode }
export interface FallbackNode extends MathNodeBase { readonly kind: 'fallback'; readonly raw: string; readonly reason: FallbackReason; readonly message: string }

export type MathNode = NumberNode | IdentNode | SymbolNode | TextNode | OperatorNode | RowNode | SignNode
  | GroupNode | FracNode | SqrtNode | ScriptNode | BigOpNode | FnNode | FallbackNode;
export type MathNodeKind = MathNode['kind'];

export interface MathIssue { readonly reason: FallbackReason; readonly message: string; readonly span: SourceSpan; readonly nodeId: MathNodeId }
export interface MathParseResult { readonly root: MathNode; readonly issues: readonly MathIssue[] }   // root never null
export interface MathExpression {
  readonly id: MathId; readonly display: boolean;
  readonly source: string; readonly span: SourceSpan;
  readonly root: MathNode;
  readonly speech: string;               // speak(root), precomputed at compile time
  readonly nodeCount: number;
  readonly issues: readonly MathIssue[];
}

/** Plain-language part names spoken in the tree (no position numbers; the screen reader reads aria-posinset/setsize). '' = row item or root. */
export type PartLabel = '' | 'numerator' | 'denominator' | 'inside the square root' | 'inside the root'
  | 'root index' | 'base' | 'exponent' | 'subscript' | 'lower limit' | 'upper limit' | 'body'
  | 'variable of integration' | 'function input' | 'inside the brackets';

// ── markdown (intermediate) ──
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;
export interface RawMath { readonly display: boolean; readonly source: string; readonly span: SourceSpan }
export interface MdTextRun { readonly kind: 'text'; readonly text: string; readonly strong: boolean; readonly em: boolean; readonly src: number }
export interface MdMathRun { readonly kind: 'math'; readonly math: RawMath; readonly strong: boolean; readonly em: boolean; readonly src: number }
export type MdRun = MdTextRun | MdMathRun;
export interface MdListItem { readonly span: SourceSpan; readonly runs: readonly MdRun[] }
export type MdBlock =
  | { readonly kind: 'heading'; readonly level: HeadingLevel; readonly span: SourceSpan; readonly runs: readonly MdRun[] }
  | { readonly kind: 'paragraph'; readonly span: SourceSpan; readonly runs: readonly MdRun[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly start: number; readonly span: SourceSpan; readonly items: readonly MdListItem[] }
  | { readonly kind: 'math'; readonly span: SourceSpan; readonly math: RawMath }
  | { readonly kind: 'rule'; readonly span: SourceSpan };
export interface MdParseResult { readonly blocks: readonly MdBlock[]; readonly warnings: readonly PackWarning[] }

// ── document model ──
export interface TextRun { readonly kind: 'text'; readonly text: string; readonly strong: boolean; readonly em: boolean }   // RAW; escaped only by render.ts
export interface MathRun { readonly kind: 'math'; readonly mathId: MathId; readonly strong: boolean; readonly em: boolean }
export interface TermRun { readonly kind: 'term'; readonly text: string; readonly entryId: string; readonly hitId: GlossaryHitId; readonly first: boolean; readonly strong: boolean; readonly em: boolean }
export type InlineRun = TextRun | MathRun | TermRun;
export type MathPlaceholder = '\uFFFC';
export interface Sentence {
  readonly id: SentenceId; readonly blockId: BlockId; readonly span: SourceSpan;
  readonly plain: string;                 // markup removed, each math = U+FFFC (the analysis text)
  readonly runs: readonly InlineRun[];    // runs are cut at sentence edges
}
interface BlockBase { readonly id: BlockId; readonly span: SourceSpan }
export interface HeadingBlock extends BlockBase { readonly kind: 'heading'; readonly level: HeadingLevel; readonly sentences: readonly Sentence[] }
export interface ParagraphBlock extends BlockBase { readonly kind: 'paragraph'; readonly sentences: readonly Sentence[] }
export interface ListItem { readonly id: BlockId; readonly span: SourceSpan; readonly sentences: readonly Sentence[] }
export interface ListBlock extends BlockBase { readonly kind: 'list'; readonly ordered: boolean; readonly start: number; readonly items: readonly ListItem[] }
export interface DisplayMathBlock extends BlockBase { readonly kind: 'math'; readonly mathId: MathId }
export interface RuleBlock extends BlockBase { readonly kind: 'rule' }
export type Block = HeadingBlock | ParagraphBlock | ListBlock | DisplayMathBlock | RuleBlock;

// ── glossary ──
export type LexiconDomain = 'academic' | 'writing' | 'math' | 'physics' | 'lab';
export interface LexiconEntry {
  readonly id: string; readonly term: string; readonly variants: readonly string[];
  readonly definition: string;            // original plain language, <= 25 words
  readonly domain: LexiconDomain; readonly caseSensitive?: true;
}
export interface LexiconMatcher { readonly pattern: RegExp; readonly byKey: ReadonlyMap<string, LexiconEntry>; readonly caseSensitiveKeys: ReadonlySet<string> } // never in PackDocument
export interface TermMatch { readonly entryId: string; readonly start: number; readonly end: number; readonly text: string }
export interface GlossaryHit { readonly id: GlossaryHitId; readonly entryId: string; readonly sentenceId: SentenceId; readonly start: number; readonly end: number; readonly text: string; readonly first: boolean }
export interface GlossaryUse { readonly entryId: string; readonly term: string; readonly definition: string; readonly hitIds: readonly GlossaryHitId[] }

// ── PromptClear ──
export type PromptCategory = 'action' | 'constraint' | 'deadline';
export type CueKind = 'imperative' | 'obligation-verb'
  | 'obligation' | 'prohibition' | 'quantity' | 'format' | 'citation' | 'presentation' | 'penalty' | 'collaboration'
  | 'anchor' | 'date' | 'weekday' | 'time' | 'relative' | 'event';
export interface CueRule { readonly id: string; readonly category: PromptCategory; readonly kind: CueKind; readonly pattern: RegExp }  // g flag; never in PackDocument
export interface Cue { readonly ruleId: string; readonly category: PromptCategory; readonly kind: CueKind; readonly start: number; readonly end: number; readonly text: string }
/** One item per (sentence, category) with >= 1 cue (deadline: only after the anchor gate). */
export interface PromptItem {
  readonly id: PromptItemId; readonly category: PromptCategory;
  readonly sentenceId: SentenceId;        // source link; always present
  readonly text: string;                  // display form (math replaced by its speech)
  readonly cues: readonly Cue[];          // evidence, >= 1
  readonly when: string | null;           // deadline only: matched phrases verbatim ("Friday · 11:59 p.m."); no date math
}
/** One checklist row per source sentence with >= 1 item, in document order. */
export interface PromptStep {
  readonly id: PromptStepId; readonly sentenceId: SentenceId;
  readonly itemIds: readonly PromptItemId[]; readonly categories: readonly PromptCategory[];
  readonly text: string; readonly when: string | null;
}
export interface PromptAnalysis { readonly items: readonly PromptItem[]; readonly steps: readonly PromptStep[] }

// ── warnings, stats, document ──
export type WarningSeverity = 'info' | 'warning';
export type WarningCode = `math-${FallbackReason}` | 'md-unclosed-display-math' | 'md-raw-html-escaped'
  | 'md-unsupported-syntax' | 'md-input-truncated' | 'pack-internal-error' | 'pack-over-target' | 'pack-over-hard-cap';
export interface PackWarning { readonly code: WarningCode; readonly severity: WarningSeverity; readonly message: string; readonly span: SourceSpan | null; readonly line: number | null; readonly mathId: MathId | null }
export interface PackStats {
  readonly sourceChars: number; readonly sourceBytes: number;
  readonly blocks: number; readonly sentences: number; readonly words: number;
  readonly math: number; readonly mathDisplay: number; readonly mathNodes: number; readonly mathWithIssues: number;
  readonly glossaryHits: number; readonly glossaryTerms: number;
  readonly actions: number; readonly constraints: number; readonly deadlines: number; readonly warnings: number;
}
export interface PackOptions {
  readonly title?: string;                    // default: first heading, else "Study Pack"
  readonly lexicon?: readonly LexiconEntry[];
  readonly cueRules?: readonly CueRule[];
  readonly glossaryInHeadings?: boolean;      // default false
  readonly maxChars?: number;                 // default 200_000
}
export interface PackDocument {
  readonly schemaVersion: 1;
  readonly packId: string;                    // 8-hex FNV-1a of normalized source -> storage namespace
  readonly title: string;
  readonly blocks: readonly Block[];
  readonly math: readonly MathExpression[];   // math[n-1].id === `m${n}`
  readonly glossaryHits: readonly GlossaryHit[];
  readonly glossary: readonly GlossaryUse[];
  readonly prompt: PromptAnalysis;
  readonly warnings: readonly PackWarning[];
  readonly stats: PackStats;
}

// ── compiler API ──
/** Built once per build by scripts/assets.ts. Identical bytes reach the Studio and verify:pack. */
export interface ViewerAssets {
  readonly js: string;          // minified ES2020 IIFE; contains no "</script" or "<!--"
  readonly css: string;         // minified; contains no "</style"
  readonly jsSha256: string;    // base64, of js exactly as inlined -> CSP script-src
  readonly cssSha256: string;   // -> CSP style-src
  readonly buildId: string;     // "clearpack 0.1.0 / esbuild 0.28.2"
}
export interface ByteBudget { readonly totalTarget: number; readonly totalHardCap: number; readonly js: number; readonly css: number; readonly shell: number }
export interface CompileOptions {
  readonly lang?: string;              // default "en"; validated
  readonly attribution?: string;       // footer text, escaped (no links)
  readonly budget?: ByteBudget;        // default {100_000, 200_000, 10_000, 8_000, 3_000}; decimal UTF-8 bytes
}
export type SizeStatus = 'ok' | 'over-target' | 'over-hard-cap';
export type BudgetPart = 'total' | 'js' | 'css' | 'shell';
export interface SizeStats {
  readonly inputBytes: number; readonly totalBytes: number;      // totalBytes == downloaded file size == Blob.size
  readonly contentBytes: number; readonly jsBytes: number; readonly cssBytes: number; readonly shellBytes: number;
  readonly budget: ByteBudget; readonly status: SizeStatus; readonly overBudgetParts: readonly BudgetPart[];
}
export interface CompileResult {
  readonly html: string;
  readonly fileName: string;                 // "clearpack-<slug>.html"
  readonly size: SizeStats;
  readonly warnings: readonly PackWarning[];
  readonly usedFallback: boolean;            // an internal error forced the emergency pack (escaped raw text in <pre>)
}

// ═════════ src/core/dom.ts (contract between render.ts and viewer/runtime.ts; types + one const) ═════════
export type AttrNode = 'data-cp-n';          // on each MathML element: the treeitem id (MathNodeId) it draws
export type AttrPart = 'data-cp-p';          // on each treeitem: short part/kind word for the "Path:" readout
export type AttrKinds = 'data-cp-kinds';     // on each step <li>: space-separated PromptCategory list
export type AttrSrc = 'data-cp-src';         // on each step <li>: SentenceId
export type AttrSet = 'data-cp-set';         // settings control -> SettingName
export type AttrAct = 'data-cp-act';         // runtime-wired button -> RuntimeAction
export type HtmlStateAttr = 'data-cp-theme' | 'data-cp-size' | 'data-cp-lh' | 'data-cp-motion' | 'data-cp-onestep' | 'data-cp-js';
export type StepKindLabel = 'Do:' | 'Rule:' | 'Due:';
export type RuntimeAction = 'one-step' | 'step-prev' | 'step-next' | 'settings-reset';
export type SettingName = 'theme' | 'size' | 'lh' | 'motion' | 'speech';
export type SingletonId = 'main' | 'cp-live' | 'cp-help-math' | 'cp-steps' | 'cp-steps-h' | 'cp-steps-progress'
  | 'cp-store-note' | 'cp-doc-h' | 'cp-glossary' | 'cp-about';
export type Theme = 'system' | 'light' | 'dark' | 'contrast';
export type TextSize = '100' | '125' | '150' | '200';
export type LineHeight = '1.5' | '1.8' | '2';
export type Motion = 'system' | 'reduce';
export type SettingsKey = 'cp:settings';
export type StepsKey = `cp:${string}:steps`;   // ${packId}; all file:// pages share ONE origin (verified)
export interface StoredSettings { readonly v: 1; readonly theme: Theme; readonly size: TextSize; readonly lh: LineHeight; readonly motion: Motion; readonly speech: boolean }
export interface StoredSteps { readonly v: 1; readonly done: readonly PromptStepId[]; readonly current: number; readonly oneStep: boolean }
export const DEFAULT_SETTINGS: StoredSettings = { v: 1, theme: 'system', size: '100', lh: '1.5', motion: 'system', speech: false };
/** RULE: a keypress either MOVES FOCUS (the screen reader speaks the focused name) or posts ONE of these to #cp-live. Never both. */
export type AnnounceText =
  | 'No smaller parts.' | 'Already at the whole equation.' | 'First part.' | 'Last part.'
  | `Path: ${string}.` | `${number} of ${number} steps done.` | `Step ${number} of ${number}. ${string}`
  | 'First step.' | 'Last step.' | 'Progress cannot be saved in this browser.';

// ═════════ Public signatures (bodies in each module) ═════════
// text.ts
export declare const MATH_PLACEHOLDER: MathPlaceholder;
export declare function escapeHtml(s: string): string;           // & < > " ' -> entities; the ONLY escaping path (text + double-quoted attrs)
export declare function utf8ByteLength(s: string): number;        // hand-rolled (no TextEncoder in core); equals Buffer.byteLength
export declare function packHash(source: string): string;         // FNV-1a, 8 hex
export declare function lineOf(source: string, offset: number): number;
export declare function normalizeKey(s: string): string;
export declare function countWords(plain: string): number;
// markdown.ts (total; never throws)
export declare function parseMarkdown(source: string): MdParseResult;
// segment.ts
export declare const ABBREVIATIONS: ReadonlySet<string>;
export declare function splitSentences(plain: string): readonly SourceSpan[];
// mathTree.ts (parseMath is total; never throws)
export declare const MATH_LIMITS: { readonly maxChars: 4000; readonly maxDepth: 40 };
export declare function tokenizeMath(source: string): readonly MathToken[];
export declare function parseMath(source: string, id: MathId): MathParseResult;
export declare function childrenOf(node: MathNode): readonly MathNode[];      // reading order == id order
export declare function walkMath(root: MathNode, visit: (node: MathNode, depth: number, parent: MathNode | null) => void): void;
export declare function findMathNode(root: MathNode, id: MathNodeId): MathNode | null;
export declare function parentId(id: MathNodeId): MathNodeId | null;
export declare function validateMathTree(root: MathNode, id: MathId): readonly string[];   // [] = valid (fuzz/tests)
// mathSpeech.ts
export declare function speak(node: MathNode): string;            // MathSpeak-like, with end markers for compound parts
export declare function kindLabel(node: MathNode): string;        // 'fraction', 'square root', 'sum of 3 terms', 'x'
export declare function partLabel(node: MathNode, parent: MathNode | null): PartLabel;
export declare function treeItemName(node: MathNode, parent: MathNode | null): string;   // part ? `${part}: ${speak(node)}` : speak(node)
// lexicon.ts / promptClear.ts
export declare const LEXICON: readonly LexiconEntry[];
export declare const CUE_RULES: readonly CueRule[];
export declare function compileLexicon(entries: readonly LexiconEntry[]): LexiconMatcher;
export declare function findTerms(text: string, matcher: LexiconMatcher): readonly TermMatch[];   // leftmost-longest; never inside U+FFFC
export declare function findCues(plain: string, rules?: readonly CueRule[]): readonly Cue[];
export declare function categorize(cues: readonly Cue[]): readonly PromptCategory[];               // applies the deadline anchor gate
export declare function analyzePrompt(sentences: readonly Sentence[], displayText: (s: Sentence) => string, rules?: readonly CueRule[]): PromptAnalysis;
// pack.ts (total, pure, deterministic)
export declare function buildPack(markdown: string, options?: PackOptions): PackDocument;
export declare function allSentences(doc: PackDocument): readonly Sentence[];
export declare function mathById(doc: PackDocument, id: MathId): MathExpression | null;
export declare function sentenceDisplayText(sentence: Sentence, math: readonly MathExpression[]): string;
// mathml.ts / render.ts (pure strings, every text escaped)
export declare function renderMathML(expr: MathExpression): string;      // <math display aria-hidden="true">, data-cp-n per node element
export declare function renderEquation(expr: MathExpression, index: number): string;   // caption + visual + role=tree outline + warning
export declare function renderInlineMath(expr: MathExpression): string;  // <span class="cp-im"><math aria-hidden>..</math><span class="cp-sr">speech</span></span>
export declare function renderSentence(doc: PackDocument, s: Sentence, stepId: PromptStepId | null): string;
export declare function renderSteps(doc: PackDocument): string;
export declare function renderGlossary(doc: PackDocument): string;
export declare function renderMain(doc: PackDocument): string;
// compiler.ts (pure, synchronous, never throws)
export declare const DEFAULT_BUDGET: ByteBudget;
export declare function compilePack(doc: PackDocument, assets: ViewerAssets, options?: CompileOptions): CompileResult;
export declare function exportPack(markdown: string, assets: ViewerAssets, pack?: PackOptions, compile?: CompileOptions): CompileResult;  // buildPack + compilePack + emergency fallback
// packScan.ts
export type ScanRule = 'script-with-src' | 'extra-script-element' | 'link-element' | 'css-import' | 'css-url'
  | 'remote-resource-attr' | 'embedding-element' | 'inline-handler' | 'style-attribute' | 'missing-csp'
  | 'csp-hash-mismatch' | 'duplicate-id' | 'dangling-idref' | 'math-not-hidden' | 'live-region-count'
  | 'tree-tabstop' | 'heading-order' | 'title-attribute' | 'nested-interactive' | 'url-in-text';
export interface ScanFinding { readonly rule: ScanRule; readonly severity: 'error' | 'info'; readonly offset: number; readonly excerpt: string }
export interface ScanReport { readonly findings: readonly ScanFinding[]; readonly errorCount: number; readonly scriptCount: number; readonly styleCount: number }
export declare function scanPack(html: string, sha256Base64?: (text: string) => string): ScanReport;
// testdata.ts
export interface CorpusCase { readonly name: string; readonly markdown: string; readonly expectWarning?: WarningCode }
export declare const MALFORMED_CASES: readonly CorpusCase[];
export declare const INJECTION_CASES: readonly CorpusCase[];

// ═════════ src/viewer/walker.ts + state.ts (pure, Node-tested) ═════════
export type WalkKey = 'ArrowDown' | 'ArrowUp' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End' | 'Enter' | ' ' | 'Escape';
export interface WalkModel { readonly root: string; parent(id: string): string | null; children(id: string): readonly string[]; part(id: string): string }
export type WalkEffect =
  | { readonly kind: 'focus'; readonly id: string }               // roving tabindex + focus(); no live text
  | { readonly kind: 'announce'; readonly text: AnnounceText }    // focus unchanged -> #cp-live (+ Web Speech if enabled)
  | { readonly kind: 'pass' };                                    // not handled: no preventDefault
export declare function walk(m: WalkModel, current: string, key: WalkKey, memory: ReadonlyMap<string, string>): WalkEffect;
export declare function expandedPath(m: WalkModel, focused: string): ReadonlySet<string>;
export declare function parseSettings(raw: string | null): StoredSettings;   // never throws
export declare function parseSteps(raw: string | null): StoredSteps;         // never throws
export interface SafeStore { get(key: SettingsKey | StepsKey): string | null; set(key: SettingsKey | StepsKey, value: string): boolean }
// runtime.ts (DOM wiring only): applies settings pre-paint, records securitypolicyviolation, boots on DOMContentLoaded, sets data-cp-js="ready"
export declare function boot(doc: Document): void;

// ═════════ src/studio/meter.ts ═════════
export interface BaselineEntry { readonly bytes: number; readonly label: string; readonly measuredOn: string; readonly method: string }  // user-entered only
export type MeterPartName = 'content' | 'reading tools (JS)' | 'styles' | 'page shell';
export interface MeterModel {
  readonly inputBytes: number; readonly packBytes: number;
  readonly parts: readonly { readonly name: MeterPartName; readonly bytes: number }[];
  readonly targetBytes: number; readonly hardCapBytes: number;
  readonly baseline: BaselineEntry | null; readonly packToBaselineRatio: number | null;
  readonly offline: { readonly errors: number; readonly passed: boolean };
}
export declare function buildMeter(result: CompileResult, scan: ScanReport, baseline: BaselineEntry | null): MeterModel;
export type StudioAnnounce = `Sample loaded: ${string}.` | `Study pack downloaded, ${number} kilobytes.`
  | `Warning: the pack is over the ${number} kilobyte budget.` | `${number} math warnings.`;

// ═════════ scripts (Node only) ═════════
export interface BuiltViewerAssets extends ViewerAssets { readonly inputs: readonly string[] }   // esbuild metafile -> plugin watchFiles
export declare function buildViewerAssets(): Promise<BuiltViewerAssets>;
export interface CheckFailure { readonly check: string; readonly subject: string; readonly detail: string }
export interface VerifyReport {
  readonly ok: boolean;
  readonly samples: readonly { readonly name: string; readonly size: SizeStats; readonly scan: ScanReport; readonly warnings: readonly PackWarning[]; readonly deterministic: boolean }[];
  readonly corpus: readonly { readonly name: string; readonly threw: boolean; readonly ms: number; readonly warningCodes: readonly WarningCode[] }[];
  readonly failures: readonly CheckFailure[];
  readonly toolchain: { readonly node: string; readonly esbuild: string; readonly typescript: string };
}
```
**buildPack pipeline:**
1. Normalize CRLF to LF, then truncate to `maxChars`.
2. `parseMarkdown`.
3. `parseMath` for each math span (IDs m1..mN in document order).
4. Split each block into sentences (IDs s1..).
5. `findTerms` (TermRuns g1..; `first` set on each entry's first use).
6. `analyzePrompt` (items p1.., steps t1..).
7. Warnings with line numbers, then stats.

Exactly one try/catch wraps the pipeline. On an internal error it returns a one-paragraph document plus a `pack-internal-error` warning.

**Contract amendments from the critique** (apply on top of the interfaces above):
- Each treeitem's label lives in its own span `id="${MathNodeId}-l"`; the treeitem uses
  `aria-labelledby` → that span; the child `role=group` sits outside the label (stops a parent's name
  from swallowing its children's text when you press Up).
- `RuntimeAction` gains `'term' | 'step-check'` (term buttons and step checkboxes carry `data-cp-act`).
- `SafeStore` is built from an injected `StorageLike = { getItem(k): string|null; setItem(k, v): void } | null`
  defined in `dom.ts`; only `runtime.ts` passes `window.localStorage`.
- `CompileOptions.includeRuntime` is dropped. The CSP-violation recorder and `smoke-browser` are dropped.
- `MeterModel.offline` becomes `staticCheck: { externalRefs: number }`, shown as
  "Static check: 0 external references" — never "offline: passed". Real offline evidence lives in TESTING.md.
- `BaselineEntry` ships as a **prefilled, labelled example** (a public course page you measure in DevTools:
  name, date, method), still editable. No invented "typical page" constant.
- `'speech'` stays in settings only if the optional Web Speech toggle ships; otherwise remove it and list it
  in LIMITATIONS.
- `fileName` slug: lowercase, `[a-z0-9-]`, collapse hyphens, ≤ 40 chars, fallback `study-pack`.
- `buildPack` step 1 normalizes `\r\n` and lone `\r` → `\n`, replaces U+FFFC, noncharacters and lone
  surrogates with U+FFFD, and truncates on a code-point boundary.
- Live region: `announce()` clears `#cp-live`, then sets the text ~60 ms later, so a repeated
  "Last part." is spoken again.
- Speech rule wording: **one utterance from the app per keypress**, in addition to the screen reader's own
  focus/state speech. Checkbox toggles post nothing extra (progress is visible text you can reach).
- Studio links in the `srcdoc` preview: when `location.protocol === 'about:'`, runtime handles
  `a[href^="#"]` clicks itself (scroll, focus, highlight). Downloaded packs keep zero-JS `:target`.
- Studio DOM is built with `createElement`/`textContent` only (warning text contains user LaTeX).
- Phase 2: `FnNode.sub` holds the base of `\log` only (`\log_2 x` reads "log base 2 of x"; child role `logBase`).
  `AccentNode { accent: AccentName; base }` replaces folding accents into identifiers, so `\vec{AB}` and
  `\overline{x+y}` are navigable (child role `accented`, part label "under the accent").
- Phase 2: interior tree labels longer than 160 characters read as "part: kind"; the root always keeps the full reading.
- Phase 3 (PromptClear): `CueKind` adds `'question'` (a question inside a list is an exercise to answer).
  `analyzePrompt` takes an optional 4th argument `contextOf(s) => { heading, listItem }`; headings are never analyzed.
  `deadlinePhrases(cues)` is exported and is the anchor gate: an anchor ("by", "before", "within", "until", "after",
  "due", or a self-anchored "one week after") followed within 4 characters by a real timing cue (weekday, date, time,
  relative time, course event; "the deadline" alone does not count), in a sentence about the reader's work (an action
  or penalty cue, or a "due"/"deadline" anchor). `PromptItem.when` is each gated phrase verbatim, joined by " · ".
- Phase 3 (glossary): terms become `TermRun`s only when the whole term lies inside one text run; headings are skipped
  unless `glossaryInHeadings`. The lexicon holds all 75 terms (none cut).
- Phase 3 (evaluation): labels and protocol in docs/LABELING.md; the frozen held-out result in docs/PROMPT_EVAL.md.
- Robustness pass (PromptClear v2): `categorize(cues, signals?)` and `deadlinePhrases(cues, signals?)` take
  `SentenceSignals { workContext, optional, heading }`; `signalsOf(plain)` is exported. Headings are analyzed but carry
  only "due"/"deadline" phrases. `LexiconEntry` gains `notAfter` and `needsContext`; `LexiconMatcher` gains `notAfter`.
  `normalizeSource` removes U+200B/U+2060/U+FEFF/U+00AD/U+180E and expands U+FB00-FB06 ligatures. Markdown list markers
  include pasted bullet glyphs. A `dev` label split (dev_* samples, excluded from demo packs) holds edge cases.
- Phase 4A (self-check cards): `MdBlock` and `Block` gain `card` (`:::check Question` … `:::`). `CardBlock { question:
  CardRun[]; body: CardPart[] }` (`CardRun = TextRun | MathRun`; parts are paragraphs, lists and display math) holds
  **no Sentences**, so `allSentences()`, PromptClear and the glossary never see card text and sentence ids never shift.
  Card math is parsed like any other. An unclosed card warns `md-unclosed-card` and its opener stays visible as text.
  Cards render as native `<details class="cp-card">` (no script).
- Phase 4A (dom.ts): `SettingName` adds `'spot'` (Spotlight Mode), `StoredSettings` adds `spot`, `HtmlStateAttr` adds
  `'data-cp-spot'`; `AttrPack = 'data-cp-pack'` (on `#cp-steps`, the namespace of `cp:<packId>:steps`); `SingletonId`
  adds `cp-glossary-h`, `cp-set`, `cp-speech-note`; the allowed values ship as `THEMES`, `TEXT_SIZES`, `LINE_HEIGHTS`,
  `MOTIONS`. `'speech'` ships (Web Speech read-aloud, off by default, with a note for screen reader users).
  `SafeStore`, `parseSettings`, `parseSteps` and `withSetting` live in `src/viewer/state.ts`.
- Phase 4A (page): order inside `<main>` is title, checklist (`#cp-steps`), "Full text" (`#cp-doc-h`; document headings
  render one level lower), document, glossary (`<dl id="cp-glossary">`). Reading settings are a collapsed `<details>`
  in a `<header>` above `<main>` (static shell markup, hidden without the script). A display equation's caption line
  holds the tree's name and a breadcrumb span that runtime.ts fills in; a clean equation ends with a collapsed LaTeX
  source `<details>` (skipped when the warning already shows the LaTeX). CSS custom properties are `--cp-*`.
  `verify:pack` fails when the viewer JS (10,000 B) or CSS (8,000 B) is over budget.
- Phase 4B (Studio): `PromptStep.sentenceId` is `SentenceId | null`; null only for a step the author adds in the Studio.
  `src/core/stepEdits.ts` (pure) has `applyStepEdits(doc, { exclude, rewrite, add })`, keyed by each step's original
  wording so edits survive live re-analysis; with no edits it returns the same object, so an unedited download is
  byte-identical to `npm run build`. Edited checklists get a new `packId` (fresh saved progress) and renumbered steps;
  an added step renders with no `data-cp-src` and no link. `checklistText(doc)` is the plain-text copy.
  `src/studio/meter.ts`: `MeterModel.staticCheck = { externalRefs }` (counted per tag); the baseline is optional and
  empty until the author enters all four fields. `src/studio/compare.ts`: an illustrative flat reading beside the
  shipped MathTree reading. The Studio (`dist/studio/index.html`, one script, one style, hash CSP) bakes in the viewer
  assets and samples; its CSP also lists the viewer's hashes because a srcdoc preview inherits the parent's policy.
  `npm run serve:dist` serves `dist/` on localhost (204 for /favicon.ico).

## 6. Key decisions
| Area | Chosen | Why | Rejected |
|---|---|---|---|
| Where analysis runs | At compile time; packs carry baked HTML + speech + labels + a ≤ 10 KB viewer, never the parser | Byte budget; a pack can't hit a parse error at runtime | Parsing on load |
| Math visuals | **Hybrid:** native MathML (`<math aria-hidden="true">`, zero bytes of renderer) for sight; an APG tree outline under each equation is the only thing spoken | Speech comes from our tested strings, not each screen reader's math engine; Chrome draws fractions/radicals/limits correctly (verified) | KaTeX (dependency, size); MathML alone (needs an NVDA add-on); CSS spans (layout bugs) |
| Keyboard pattern | `role=tree/group/treeitem`, roving tabindex, one tab stop per display equation; ↓ child (remembers last visited), ↑ parent, ←/→ siblings, Home root, End last sibling, Enter/Space "Path:" readout, Escape back to root | Real focus moves make the screen reader speak and let magnifiers follow; NVDA enters focus mode on `role=tree` | `role=application` + live region for everything |
| Duplicate speech | Focus speaks when focus moves; the polite live region speaks only when it doesn't (edges, Path readout); names never contain "2 of 3" (the SR reads `aria-posinset`) | One utterance source per keypress, enforced by the contract lint | Live-announcing roles on top of focus speech |
| Explorer scope | Display math (`$$`) only; inline math = hidden MathML + one visually-hidden reading | No tab stop per `$n$` mid-sentence | Inline explorer |
| Jargon | Inline `<button aria-expanded aria-controls>` + hidden definition callout; first use only; Escape closes and returns focus; a static glossary `<dl>` as the alternative format | `<details>` gets hoisted out of `<p>` (verified); popover opens away from the word | popover, details, `title` tooltips |
| Checklist | One row per source sentence with visible **Do: / Rule: / Due:** prefixes and the verbatim "when" phrase; plain anchors to the sentence and back, highlighted with `:target`; one-step mode via an `aria-pressed` toggle | Jump/highlight/return work with zero JS (verified) | One row per item (cluttered) |
| Markdown | ~170 LOC subset: ATX headings, paragraphs, single-level lists, `---`, bold/italic, `$…$` (pandoc rule, so "$5 and $10" isn't math), `$$…$$`, backslash escapes. Everything else stays literal text; `escapeHtml` is the single output chokepoint | No HTML passthrough path exists, so nothing needs sanitizing | marked/markdown-it |
| Math grammar | Recursive descent: relation > additive > sign > product (explicit + implicit) > `^`/`_` > atom; flat rows with operator leaves; path IDs (`m1-0-2`). Spec subset + Greek, `\cdot \times \pm \le \ne \infty`, `\sin…\ln`, `\lim`, `dx`, `\text`. Unknown command → local fallback leaf; structural error → whole-expression fallback + plain-language warning | Verified on quadratic, pendulum, sum, integral, limit + 5,000 fuzz inputs | Error-tolerant partial trees (mislead SR users) |
| Embedding + CSP | `compilePack(doc, assets)`; esbuild builds the minified runtime + CSS once; one `<script>`, one `<style>`; hash-based meta CSP `default-src 'none'` | Studio and verify:pack produce identical bytes; CSP verified to block injected scripts, remote images and fetch over `file://` | `'unsafe-inline'`; generated source files |
| Byte meter | Decimal UTF-8 bytes, uncompressed; measured pack bytes stacked by part vs the 100 KB line, shown as a table; before/after ratio only against a page actually measured (labelled) | Every number on screen is measured, with its method | A hard-coded "typical page = X MB" |
| Preview | `<iframe sandbox="allow-scripts" title="Study pack preview" srcdoc>` with the exact exported HTML, debounced | Verified a hashed-CSP pack runs there | New window |
| Hosting | Public GitHub repo + GitHub Pages serving the single-file Studio (gh CLI is signed in as nakulSolai) — **only with your approval** | Gives Devpost both the source link and the demo link | Vercel/Netlify |
| Honest evidence | Golden + speech snapshots; seeded fuzz; precision/recall **in-sample and on your held-out paragraph, separately, with n**; NVDA Speech Viewer log; keyboard table; Lighthouse; offline + Slow 3G runs; a `contrast.test.ts` (themes ≥ 7:1, focus ring ≥ 3:1); an explicit "not tested" list | The rubric rewards honest testing; snapshots alone pass by construction | Outcome claims |

## 7. Phases (EST; now ≈ Sat 00:45)
Gate for every phase: `npm run verify` green, then a summary of results + edge cases and a git commit.
Every phase ends in something you can open: Phase 1 already produces a real pack (walking skeleton),
later phases deepen it.

| Phase | Schedule (per-phase pauses) | Content | Exit check |
|---|---|---|---|
| **1. Scaffold + walking skeleton** | ~2.5 h right after you approve (tonight), then sleep to ~09:00 | git init, `.gitattributes`, package.json, tsconfigs, deps; `types.ts`/`dom.ts`; port prototype math + tests; minimal `markdown.ts` (headings, paragraphs, `$$`); minimal `pack.ts`; `render.ts` (main + static equation); `compiler.ts` (shell, CSP, size); `assets.ts`; `packScan.ts` (spec gate rules); `verify-pack.ts`; `calculus_pset.md` | `npm run verify` green; `dist/packs/calculus.html` opens via `file://` |
| **2. MathTree + walker** | Sat 09:00–13:00 (NVDA smoke test 13:00) | Finish parser tiers + fallbacks, 5,000-input fuzz, 10–15 speech goldens; `mathml.ts`; tree outline + caption + warning; `walker.ts` + tests; runtime wiring with `#cp-live` | The calculus pack walks numerator → −b → + → sqrt → radicand → denominator with no mouse; `\frac{a+b` shows its warning |
| **3. PromptClear** | Sat 13:30–17:30 | Write `physics_lab.md`, `oer_chapter.md` and the hand labels **before** rule tuning; full Markdown (lists, emphasis, inline `$`); `segment.ts`; `lexicon.ts` (start at 50 original definitions, grow to 75 if time allows); `promptClear.ts`; `eval:prompt` | Every item links to its sentence; precision/recall printed; misses listed |
| **4. Pack polish + Studio** | Sat 18:00–22:30 | Term disclosures, checklist + one-step mode, glossary, settings (size, spacing, theme), print basics; Studio: sample buttons, labelled textarea, debounced preview, meter table, warnings, Blob download; README skeleton | All 3 packs < 100,000 B with 0 warnings; a checklist link works inside the preview |
| **Feature freeze** | **Sat 23:00** | After this, fixes only; unfinished pieces are disabled cleanly; push to GitHub + Pages if approved | |
| **5. Accessibility + offline proof** | Sun 07:00–11:00 (sleep Sat 23:30–07:00) | Keyboard-only table (pack and Studio) at 100/200/400% zoom; Wi-Fi off + `file://` (0 requests, 0 console errors); Slow 3G timings; Lighthouse via `serve:dist`; dark / forced-colors / reduced-motion emulation | TESTING.md filled with evidence files |
| **Submission** | Sun 11:00–16:00 | README, LIMITATIONS, CREDITS, TESTING, DEVPOST.md drafts; final `npm run verify`; screenshots; Devpost form | **You submit by 4:00 PM** |

Each phase ends with a pause for your review and commit before the next one starts.

**Tasks only you can do** (★ = also counts as your own contribution to the build):
1. ★ **Write the held-out test paragraph** (~10 min, Sat morning): a short, realistic assignment prompt in your
   own words, plus which sentences are actions/constraints/deadlines. It is never used for tuning, so it gives
   PromptClear an honest out-of-sample score.
2. **NVDA smoke test** (~20 min, Sat ~13:00 once Phase 2 is in): install NVDA from nvaccess.org yourself, open
   the calculus pack, walk equation 1 with Speech Viewer on. Full run with a saved Speech Viewer log on Sunday.
3. **Measure one public course page** in Chrome DevTools (~5 min): transferred bytes, page name, date. Becomes
   the labelled example baseline.
4. Approve the public repo name and the Pages deploy; check which fields the Devpost submission form has.
5. Screenshots (list below), optional captioned 2–3 min video, and the final Devpost submit.
6. Suggested: pause OneDrive sync for the build (Settings → Pause syncing → 24 hours); OneDrive can lock files
   in `.git` and `node_modules` mid-command.

## 8. Devpost package checklist
- **Pitch** (one line) + project name + you as the sole team member.
- **Learning story**, seven headings: problem · intended users · solution · tools · challenges · what I learned ·
  before-and-after (quadratic formula flat reading → tree walk; prompt paragraph → checklist).
- **Something to evaluate:** Pages link to the Studio + the single-file Studio and sample packs as downloads +
  README setup ("no install: open the file"; rebuild with Node ≥ 26, `npm ci`, `npm run verify`).
- **Screenshots** (each with caption + alt text): (1) Studio with a sample and meter; (2) pack reading column;
  (3) equation with the focused tree item and visual highlight; (4) an open jargon definition; (5) checklist with
  a highlighted source sentence; (6) one-step mode; (7) contrast or dark theme at 200% text. Evidence shots:
  NVDA Speech Viewer, DevTools Network showing 0 requests offline, the `\frac{a+b` warning, 400% zoom.
- **Credits:** Gemini (ideation and planning chat), Claude (code, samples, lexicon, labels, tests, write-up drafts),
  TypeScript + esbuild (dev-only), NVDA + Lighthouse + Chrome (testing). No pre-existing code. Samples are
  original synthetic text.

## 9. Risks and what to cut first
| Risk | Mitigation |
|---|---|
| Scope overruns | Walking skeleton first, so there is always a working pack; cut list below, applied in order |
| NVDA behaves unexpectedly | Smoke test Saturday, not Sunday; report results exactly as observed |
| CSP hash mismatch silently kills the runtime | Hashes computed over the exact inlined text and re-checked by verify:pack; `data-cp-js="ready"` checked |
| Tree labels bloat the pack (≈ nodes × depth) | Per-part bytes printed every run; long interior labels fall back to `part: kind` ("numerator: sum of 3 terms") |
| Regex backtracking on a big paste | Bounded patterns; a test runs a 200 KB input in < 500 ms; `maxChars` truncation with a warning |
| PromptClear false positives | Deadline anchor gate; every item links to its sentence; P/R published with the misses |
| Public deploy not approved in time | Captioned walkthrough video becomes mandatory; source + dist zip attached if the form allows |

**Cut order:** (1) Web Speech read-aloud; (2) print / forced-colors polish beyond basics; (3) localStorage
persistence (keep in-memory state); (4) math extras (fn, lim, text, dx), with samples avoiding them;
(5) lexicon held at 50; (6) LaTeX-source disclosure and click-to-focus.
**Never cut:** never-throw + fuzz, single-point escaping, verify:pack, the walker and the one-speech-source rule,
two-way source links, keyboard access, the NVDA run, honest LIMITATIONS.
