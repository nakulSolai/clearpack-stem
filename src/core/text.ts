/**
 * Small text utilities shared by every core module.
 * escapeHtml() is the ONLY escaping path for text that reaches the exported HTML.
 */
import type { MathPlaceholder } from './types.ts';

/** Stands in for one math expression inside Sentence.plain (the analysis text). */
export const MATH_PLACEHOLDER: MathPlaceholder = '\uFFFC';

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes & < > " ' so the result is safe as element text and inside double-quoted attributes. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

/**
 * UTF-8 byte length without TextEncoder (core has no DOM/Node libs).
 * A lone surrogate counts 3 bytes, because encoders replace it with U+FFFD (EF BF BD).
 * Matches Buffer.byteLength and Blob.size for any string.
 */
export function utf8ByteLength(s: string): number {
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3; // BMP char above U+07FF, or a lone low surrogate
    }
  }
  return bytes;
}

/** FNV-1a (32-bit) over UTF-16 code units, as 8 lowercase hex chars. Deterministic pack id. */
export function packHash(source: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < source.length; i++) {
    h ^= source.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** 1-based line number of a UTF-16 offset in LF-normalized text. */
export function lineOf(source: string, offset: number): number {
  const end = Math.max(0, Math.min(offset, source.length));
  let line = 1;
  for (let i = 0; i < end; i++) if (source.charCodeAt(i) === 10) line++;
  return line;
}

/** Lowercase, whitespace-collapsed key for lexicon and term lookups. */
export function normalizeKey(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Counts words in analysis text; each math placeholder counts as one word. */
export function countWords(plain: string): number {
  let n = 0;
  for (const w of plain.split(/\s+/)) {
    if (w.includes(MATH_PLACEHOLDER) || /[\p{L}\p{N}]/u.test(w)) n++;
  }
  return n;
}

const LIGATURES: Readonly<Record<string, string>> = {
  '\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl', '\uFB05': 'st', '\uFB06': 'st',
};

export interface NormalizedSource {
  readonly text: string;
  readonly truncated: boolean;
}

/**
 * Step 1 of buildPack (critique amendment):
 * - CRLF and lone CR become LF;
 * - U+FFFC (our math placeholder), noncharacters, lone surrogates and C0 controls other than
 *   tab/LF become U+FFFD, so pasted rich text can't shift placeholder-to-math mapping;
 * - truncation to maxChars never splits a surrogate pair;
 * - text pasted from PDFs, Word and web pages is cleaned: zero-width spaces, word joiners, stray BOMs and soft
 *   hyphens are removed (they silently split words such as "Sub\u200Bmit"), and ligatures (U+FB00-FB06) become
 *   plain letters ("\uFB01nd" -> "find"). Zero-width joiners stay: emoji and some scripts need them.
 */
export function normalizeSource(source: string, maxChars: number): NormalizedSource {
  let t = source.replace(/\r\n?/g, '\n');
  t = t.replace(/[\u200B\u2060\uFEFF\u00AD\u180E]/g, '');
  t = t.replace(/[\uFB00-\uFB06]/g, (c) => LIGATURES[c] ?? c);
  t = t.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFC\uFDD0-\uFDEF\uFFFE\uFFFF]/g, '\uFFFD');
  // Lone surrogates -> U+FFFD (lib es2020 has no String.prototype.toWellFormed).
  t = t.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
  // Astral noncharacters (U+1FFFE, U+1FFFF, ... U+10FFFF).
  t = t.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, (pair) => {
    const cp = pair.codePointAt(0) ?? 0;
    return (cp & 0xfffe) === 0xfffe ? '\uFFFD' : pair;
  });
  if (t.length <= maxChars) return { text: t, truncated: false };
  let cut = Math.max(0, maxChars);
  const last = t.charCodeAt(cut - 1);
  if (cut > 0 && last >= 0xd800 && last <= 0xdbff) cut--;
  return { text: t.slice(0, cut), truncated: true };
}

/** Safe download-file slug: lowercase [a-z0-9-], collapsed hyphens, at most 40 chars, never empty. */
export function slugify(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug === '' ? 'study-pack' : slug;
}
