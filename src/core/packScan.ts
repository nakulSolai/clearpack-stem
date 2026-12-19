/**
 * Static safety + ARIA gate for a compiled pack (used by verify:pack and the Studio meter).
 * Pure string scanning with a small HTML tokenizer: no DOM, never throws.
 */

export type ScanRule = 'script-with-src' | 'extra-script-element' | 'link-element' | 'css-import' | 'css-url'
  | 'remote-resource-attr' | 'embedding-element' | 'inline-handler' | 'style-attribute' | 'missing-csp'
  | 'csp-hash-mismatch' | 'duplicate-id' | 'dangling-idref' | 'math-not-hidden' | 'live-region-count'
  | 'tree-tabstop' | 'treeitem-label';
export interface ScanFinding { readonly rule: ScanRule; readonly severity: 'error' | 'info'; readonly offset: number; readonly excerpt: string }
export interface ScanReport { readonly findings: readonly ScanFinding[]; readonly errorCount: number; readonly scriptCount: number; readonly styleCount: number }

interface Tag {
  readonly name: string;
  readonly start: number;
  readonly isEnd: boolean;
  readonly selfClosing: boolean;
  readonly attrs: ReadonlyMap<string, string>;   // lowercased names, entity-decoded values, first occurrence wins
  readonly text: string | null;                  // content of a raw-text element (script, style, title, ...)
}

const RAW_TEXT = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'plaintext']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const EMBEDDING = new Set(['iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'base', 'form', 'portal']);
const IDREF_ATTRS = new Set(['aria-controls', 'aria-labelledby', 'aria-describedby', 'aria-owns', 'aria-activedescendant',
  'aria-details', 'aria-errormessage', 'aria-flowto', 'for', 'headers']);
const RESOURCE_ATTRS = new Set(['src', 'poster', 'data', 'action', 'formaction', 'background', 'manifest', 'lowsrc', 'dynsrc']);
// The HTML tokenizer's whitespace (not JS \s, which also matches U+00A0 and friends).
const ATTR_NAME = /[^\t\n\f\r />][^\t\n\f\r />=]*/y;
const NAMED_ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

const isWs = (c: string): boolean => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
const isLetter = (c: string): boolean => /^[A-Za-z]$/.test(c);
const tokens = (s: string): string[] => s.split(/[\t\n\f\r ]+/).filter((t) => t !== '');

function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e.charAt(0) !== '#') return NAMED_ENTITIES[e.toLowerCase()] ?? m;
    const cp = e.charAt(1) === 'x' || e.charAt(1) === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return cp > 0 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff) ? String.fromCodePoint(cp) : '\uFFFD';
  });
}

/** Start/end tags in document order. Comments, doctypes and bogus comments are skipped; raw-text content is captured. */
function tokenize(html: string): Tag[] {
  const tags: Tag[] = [];
  const len = html.length;
  let i = 0;
  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    if (html.startsWith('<!--', lt)) {
      const e = html.indexOf('-->', lt + 2);   // from lt+2 so "<!-->" and "<!--->" close themselves, as in browsers
      i = e < 0 ? len : e + 3;
      continue;
    }
    const next = html.charAt(lt + 1);
    const isEnd = next === '/';
    const nameAt = isEnd ? lt + 2 : lt + 1;
    if (next === '!' || next === '?' || (isEnd && !isLetter(html.charAt(nameAt)))) {
      const e = html.indexOf('>', lt + 1);
      i = e < 0 ? len : e + 1;
      continue;
    }
    if (!isLetter(html.charAt(nameAt))) { i = lt + 1; continue; }   // a lone "<" is text

    let j = nameAt;
    while (j < len && !isWs(html.charAt(j)) && html.charAt(j) !== '/' && html.charAt(j) !== '>') j++;
    const name = html.slice(nameAt, j).toLowerCase();
    const attrs = new Map<string, string>();
    let selfClosing = false;
    while (j < len) {
      const c = html.charAt(j);
      if (c === '>') { j++; break; }
      if (isWs(c)) { j++; continue; }
      if (c === '/') { selfClosing = html.charAt(j + 1) === '>'; j++; continue; }
      ATTR_NAME.lastIndex = j;
      const m = ATTR_NAME.exec(html);
      if (m === null) { j++; continue; }
      const attr = m[0].toLowerCase();
      let k = ATTR_NAME.lastIndex;
      while (k < len && isWs(html.charAt(k))) k++;
      let value = '';
      if (html.charAt(k) === '=') {
        k++;
        while (k < len && isWs(html.charAt(k))) k++;
        const q = html.charAt(k);
        if (q === '"' || q === "'") {
          const e = html.indexOf(q, k + 1);
          value = html.slice(k + 1, e < 0 ? len : e);
          k = e < 0 ? len : e + 1;
        } else {
          let e = k;
          while (e < len && !isWs(html.charAt(e)) && html.charAt(e) !== '>') e++;
          value = html.slice(k, e);
          k = e;
        }
      }
      j = k;
      if (!attrs.has(attr)) attrs.set(attr, decodeEntities(value));
    }

    let text: string | null = null;
    if (!isEnd && RAW_TEXT.has(name)) {
      const close = new RegExp(`</${name}(?=[\\t\\n\\f\\r />]|$)`, 'gi');
      close.lastIndex = j;
      const m = close.exec(html);
      text = html.slice(j, m ? m.index : len);
      const gt = m ? html.indexOf('>', m.index) : -1;
      j = gt < 0 ? len : gt + 1;
    }
    tags.push({ name, start: lt, isEnd, selfClosing, attrs, text });
    i = j;
  }
  return tags;
}

/** True when an attribute would make the page reach outside itself. */
function isExternal(attr: string, raw: string): boolean {
  // Browsers drop control chars and spaces around URLs and read "\" as "/".
  const v = raw.replace(/[\u0000-\u0020\u007f]+/g, '').replace(/\\/g, '/').toLowerCase();
  if (attr === 'href' || attr === 'xlink:href') return !v.startsWith('#');
  if (attr === 'srcset' || attr === 'ping') return v !== '';
  return RESOURCE_ATTRS.has(attr) && !v.startsWith('data:');
}

function parseCsp(content: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const part of content.split(';')) {
    const [name, ...sources] = tokens(part);
    if (name !== undefined && !directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), sources);
  }
  return directives;
}

interface TreeCount { readonly offset: number; tabstops: number }
interface Open { readonly name: string; readonly tree: TreeCount | null }
interface Inline { readonly text: string; readonly offset: number; readonly hasSrc: boolean }

/**
 * Scans one compiled pack. With sha256Base64, also recomputes the hash of the exact <script> and
 * <style> contents and checks them against the CSP.
 */
export function scanPack(html: string, sha256Base64?: (text: string) => string): ScanReport {
  const src = typeof html === 'string' ? html : '';
  const findings: ScanFinding[] = [];
  const add = (rule: ScanRule, offset: number): void => {
    findings.push({ rule, severity: 'error', offset, excerpt: src.slice(offset, offset + 80).replace(/\s+/g, ' ') });
  };
  const ids = new Set<string>();
  const refs: { readonly target: string; readonly offset: number }[] = [];
  const labels: { readonly target: string; readonly offset: number }[] = [];
  const scripts: Inline[] = [];
  const styles: Inline[] = [];
  const stack: Open[] = [];
  const closeTree = (t: TreeCount): void => { if (t.tabstops !== 1) add('tree-tabstop', t.offset); };
  let csp: { readonly offset: number; readonly directives: Map<string, string[]> } | null = null;
  let firstInline = -1;
  let bodySeen = false;
  let liveCount = 0;
  let secondLive = 0;

  for (const tag of tokenize(src)) {
    const { name, attrs, start } = tag;
    if (tag.isEnd) {
      let k = stack.length - 1;
      while (k >= 0 && stack[k]?.name !== name) k--;
      if (k >= 0) {
        for (const o of stack.splice(k).reverse()) if (o.tree) closeTree(o.tree);
      }
      continue;
    }
    if (name === 'body') bodySeen = true;

    if (name === 'script' || name === 'style') {
      const inline: Inline = { text: tag.text ?? '', offset: start, hasSrc: attrs.has('src') };
      if (firstInline < 0) firstInline = start;
      if (name === 'script') {
        scripts.push(inline);
        if (inline.hasSrc) add('script-with-src', start);
        if (scripts.length > 1) add('extra-script-element', start);
      } else {
        styles.push(inline);
        if (/@import/i.test(inline.text)) add('css-import', start);
        if (/url\s*\(|image-set\s*\(/i.test(inline.text)) add('css-url', start);
      }
    }
    if (name === 'link') add('link-element', start);
    const equiv = (attrs.get('http-equiv') ?? '').trim().toLowerCase();
    if (EMBEDDING.has(name) || (name === 'meta' && equiv === 'refresh')) add('embedding-element', start);
    // Browsers ignore a CSP <meta> outside <head>.
    if (name === 'meta' && equiv === 'content-security-policy' && csp === null && !bodySeen) {
      csp = { offset: start, directives: parseCsp(attrs.get('content') ?? '') };
    }
    if (name === 'math' && (attrs.get('aria-hidden') ?? '').trim().toLowerCase() !== 'true') add('math-not-hidden', start);

    for (const [attr, value] of attrs) {
      if (attr.length > 2 && attr.startsWith('on')) add('inline-handler', start);
      else if (attr === 'style') add('style-attribute', start);
      else if (isExternal(attr, value)) add('remote-resource-attr', start);
      if (attr === 'id' && value !== '') {
        if (ids.has(value)) add('duplicate-id', start);
        ids.add(value);
        if (value === 'cp-live' && ++liveCount === 2) secondLive = start;
      }
      if (IDREF_ATTRS.has(attr)) for (const target of tokens(value)) refs.push({ target, offset: start });
      if (attr === 'href') {
        const v = value.trim();
        if (v.length > 1 && v.startsWith('#')) refs.push({ target: v.slice(1), offset: start });
      }
    }

    const roles = tokens((attrs.get('role') ?? '').toLowerCase());
    if (roles.includes('treeitem')) {
      const label = (attrs.get('id') ?? '') + '-l';
      if (label === '-l' || !tokens(attrs.get('aria-labelledby') ?? '').includes(label)) add('treeitem-label', start);
      else labels.push({ target: label, offset: start });
    }
    const tree: TreeCount | null = roles.includes('tree') ? { offset: start, tabstops: 0 } : null;
    if (attrs.has('tabindex') && parseInt(attrs.get('tabindex') ?? '', 10) === 0) {
      for (const o of stack) if (o.tree) o.tree.tabstops++;
      if (tree) tree.tabstops++;
    }
    if (VOID.has(name) || tag.selfClosing || tag.text !== null) {
      if (tree) closeTree(tree);
    } else {
      stack.push({ name, tree });
    }
  }
  for (const o of stack) if (o.tree) closeTree(o.tree);

  for (const r of refs) if (!ids.has(r.target)) add('dangling-idref', r.offset);
  for (const l of labels) if (!ids.has(l.target)) add('treeitem-label', l.offset);
  if (liveCount !== 1) add('live-region-count', secondLive);

  if (csp === null) {
    add('missing-csp', 0);
  } else {
    const policy = csp;
    if (!(policy.directives.get('default-src') ?? []).some((s) => s.toLowerCase() === "'none'")) add('missing-csp', policy.offset);
    if (firstInline >= 0 && policy.offset > firstInline) add('missing-csp', policy.offset);   // too late to cover them
    if (sha256Base64 !== undefined) {
      const allows = (directive: string, text: string): boolean => {
        let hash: string;
        try { hash = sha256Base64(text); } catch { return false; }
        const sources = policy.directives.get(directive) ?? policy.directives.get('default-src') ?? [];
        return sources.includes(`'sha256-${hash}'`);
      };
      for (const s of scripts) if (!s.hasSrc && !allows('script-src', s.text)) add('csp-hash-mismatch', s.offset);
      for (const s of styles) if (!allows('style-src', s.text)) add('csp-hash-mismatch', s.offset);
    }
  }

  findings.sort((a, b) => a.offset - b.offset);
  return {
    findings,
    errorCount: findings.filter((f) => f.severity === 'error').length,
    scriptCount: scripts.length,
    styleCount: styles.length,
  };
}
