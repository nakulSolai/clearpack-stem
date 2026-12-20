/**
 * ClearPack STEM — shared core types (the contract every module implements).
 * Source of truth: docs/PLAN.md §5 + "Contract amendments". Erasable TypeScript only.
 */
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
export type CompilerId = `cp-${string}` | `${MathId}-cap` | `${GlossaryHitId}-def` | `${PromptStepId}-c`
  /** Label span of a treeitem; the treeitem points at it with aria-labelledby (amendment). */
  | `${MathNodeId}-l`;

// ── math tokens ──
export type MathTokenKind = 'number' | 'letter' | 'command' | 'op' | 'rel' | 'open' | 'close'
  | 'sup' | 'sub' | 'text' | 'env' | 'symbol' | 'eof';
export interface MathToken { readonly kind: MathTokenKind; readonly text: string; readonly span: SourceSpan }

// ── math tree ──
export type MathRole = 'root' | 'numerator' | 'denominator' | 'radicand' | 'index' | 'base' | 'subscript'
  | 'superscript' | 'lowerLimit' | 'upperLimit' | 'body' | 'differential' | 'argument' | 'operand'
  | 'term' | 'factor' | 'side' | 'operator' | 'content' | 'logBase' | 'accented';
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
/** `sub` is only ever set for \log (its base: \log_2 x reads "log base 2 of x"); children order: sub, sup, arg. */
export interface FnNode extends MathNodeBase { readonly kind: 'fn'; readonly name: FnName; readonly sub: MathNode | null; readonly sup: MathNode | null; readonly arg: MathNode }
/** \vec \bar \hat \tilde \dot \ddot (\overline, \widehat, \widetilde normalize to bar, hat, tilde) over any sub-expression. */
export type AccentName = 'vec' | 'bar' | 'hat' | 'tilde' | 'dot' | 'ddot';
export interface AccentNode extends MathNodeBase { readonly kind: 'accent'; readonly accent: AccentName; readonly base: MathNode }
export interface FallbackNode extends MathNodeBase { readonly kind: 'fallback'; readonly raw: string; readonly reason: FallbackReason; readonly message: string }

export type MathNode = NumberNode | IdentNode | SymbolNode | TextNode | OperatorNode | RowNode | SignNode
  | GroupNode | FracNode | SqrtNode | ScriptNode | BigOpNode | FnNode | AccentNode | FallbackNode;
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
  | 'variable of integration' | 'function input' | 'inside the brackets' | 'log base' | 'under the accent';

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
  | { readonly kind: 'rule'; readonly span: SourceSpan }
  /** `:::check Question` … `:::` self-check card; the body holds no headings and no nested cards. */
  | { readonly kind: 'card'; readonly span: SourceSpan; readonly question: readonly MdRun[]; readonly body: readonly MdBlock[] };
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
/** Text inside a self-check card: no sentence ids and no glossary terms, so cards never reach PromptClear. */
export type CardRun = TextRun | MathRun;
export type CardPart =
  | { readonly kind: 'p'; readonly runs: readonly CardRun[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: readonly (readonly CardRun[])[] }
  | { readonly kind: 'math'; readonly mathId: MathId };
/** Active-recall card rendered as a native <details>: the question is the summary, the body the answer. */
export interface CardBlock extends BlockBase { readonly kind: 'card'; readonly question: readonly CardRun[]; readonly body: readonly CardPart[] }
export type Block = HeadingBlock | ParagraphBlock | ListBlock | DisplayMathBlock | RuleBlock | CardBlock;

// ── glossary ──
export type LexiconDomain = 'academic' | 'writing' | 'math' | 'physics' | 'lab';
export interface LexiconEntry {
  readonly id: string; readonly term: string; readonly variants: readonly string[];
  readonly definition: string;            // original plain language, <= 25 words
  readonly domain: LexiconDomain; readonly caseSensitive?: true;
  /** Amendment (robustness pass): a match right after one of these words means something else ("word limit"). */
  readonly notAfter?: readonly string[];
  /** Amendment: an everyday word with a technical sense; defined only in documents that show this domain. */
  readonly needsContext?: true;
}
export interface LexiconMatcher {   // never in PackDocument
  readonly pattern: RegExp; readonly byKey: ReadonlyMap<string, LexiconEntry>; readonly caseSensitiveKeys: ReadonlySet<string>;
  readonly notAfter: ReadonlyMap<string, ReadonlySet<string>>;   // entry id -> lowercase preceding words that cancel a match
}
export interface TermMatch { readonly entryId: string; readonly start: number; readonly end: number; readonly text: string }
export interface GlossaryHit { readonly id: GlossaryHitId; readonly entryId: string; readonly sentenceId: SentenceId; readonly start: number; readonly end: number; readonly text: string; readonly first: boolean }
export interface GlossaryUse { readonly entryId: string; readonly term: string; readonly definition: string; readonly hitIds: readonly GlossaryHitId[] }

// ── PromptClear ──
export type PromptCategory = 'action' | 'constraint' | 'deadline';
/** 'question' (amendment, Phase 3): a question inside a list is an exercise to answer. */
export type CueKind = 'imperative' | 'obligation-verb' | 'question'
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
  readonly when: string | null;           // deadline only: each gated phrase verbatim, joined by " · " ("by Friday at 11:59 p.m."); no date math
}
/** One checklist row per source sentence with >= 1 item, in document order. */
export interface PromptStep {
  /** null only for a step the author added in the Studio (stepEdits.ts): it has no source sentence to link to. */
  readonly id: PromptStepId; readonly sentenceId: SentenceId | null;
  readonly itemIds: readonly PromptItemId[]; readonly categories: readonly PromptCategory[];
  readonly text: string; readonly when: string | null;
}
export interface PromptAnalysis { readonly items: readonly PromptItem[]; readonly steps: readonly PromptStep[] }

// ── warnings, stats, document ──
export type WarningSeverity = 'info' | 'warning';
export type WarningCode = `math-${FallbackReason}` | 'md-unclosed-display-math' | 'md-unclosed-card' | 'md-raw-html-escaped'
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
