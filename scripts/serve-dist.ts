/**
 * npm run serve:dist: serves dist/ on http://localhost:<port> (default 4173) for Lighthouse and Slow 3G runs.
 * Static files only, localhost only, read-only. "/" redirects to the Studio; /favicon.ico answers 204 so the
 * browser's automatic request does not show up as a 404 in the console. Paths cannot escape dist/.
 *
 *   node scripts/serve-dist.ts [--port=4173]
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, relative, sep } from 'node:path';
import { ROOT } from './packs.ts';

const DIST = join(ROOT, 'dist');
const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
};

/** The file under dist/ for a URL path, or null if it would leave dist/. */
export function resolveInDist(urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0]?.split('#')[0] ?? '/');
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const file = normalize(join(DIST, decoded.endsWith('/') ? `${decoded}index.html` : decoded));
  const rel = relative(DIST, file);
  return rel === '' || rel.startsWith('..') || rel.split(sep).includes('..') ? null : file;
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = req.url ?? '/';
  const send = (status: number, body = '', headers: Record<string, string> = {}): void => {
    res.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method not allowed', { Allow: 'GET, HEAD' });
  if (url === '/favicon.ico') return send(204);
  if (url === '/' || url === '') return send(302, '', { Location: '/studio/' });
  const file = resolveInDist(url);
  if (!file) return send(403, 'Forbidden', { 'Content-Type': 'text/plain; charset=utf-8' });
  try {
    if (!(await stat(file)).isFile()) return send(404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': String(body.length), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    send(404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
}

if (import.meta.main) {
  const flag = process.argv.find((a) => a.startsWith('--port='));
  const port = Number(flag?.slice(7) ?? process.env.PORT ?? 4173);
  createServer((req, res) => { void handle(req, res); }).listen(port, '127.0.0.1', () => {
    console.log(`serving ${relative(ROOT, DIST)}/ at http://localhost:${port}/studio/ (packs under /packs/). Ctrl+C to stop.`);
  });
}
