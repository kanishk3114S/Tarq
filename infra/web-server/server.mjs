/**
 * Serves the built web app with the headers production needs (PRD 52). Used by the web image and by browser tests, so
 * both run under the same security policy. Files are read and compressed once at start.
 */
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.svg', '.txt', '.json']);

/**
 * Inline scripts are never allowed. Inline styles are: React writes style attributes for measured positions, and the
 * dialog library adds one style element to stop the page behind it from scrolling (see ADR-0024).
 * @param {{apiOrigin: string, storageOrigin?: string, trackerOrigin?: string, secure: boolean}} options
 */
export function securityHeaders({ apiOrigin, storageOrigin = '', trackerOrigin = '', secure }) {
  // Recordings go straight to the storage and come straight from it, never through the web server.
  const media = [apiOrigin, storageOrigin].filter(Boolean).join(' ');
  const policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `media-src 'self' blob: ${media}`,
    `connect-src 'self' ${[media, trackerOrigin].filter(Boolean).join(' ')}`,
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    ...(secure ? ['upgrade-insecure-requests'] : []),
  ];
  return {
    'Content-Security-Policy': policy.join('; '),
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'microphone=(self), camera=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
  };
}

async function load(root) {
  const files = new Map();
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  await Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const path = resolve(entry.parentPath, entry.name);
        const name = `/${path.slice(resolve(root).length + 1).replaceAll('\\', '/')}`;
        const body = await readFile(path);
        const type = extname(name);
        const small = COMPRESSIBLE.has(type);
        files.set(name, {
          body,
          type: TYPES[type] ?? 'application/octet-stream',
          etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`,
          br: small ? await brotli(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }) : null,
          gzip: small ? await gzip(body, { level: 9 }) : null,
        });
      }),
  );
  return files;
}

/** @param {{root: string, apiOrigin: string, storageOrigin?: string, trackerOrigin?: string, secure?: boolean, devPages?: boolean}} options */
export async function createWebServer({
  root,
  apiOrigin,
  storageOrigin,
  trackerOrigin,
  secure = false,
  devPages = false,
}) {
  const files = await load(root);
  if (!files.has('/index.html') || !files.has('/404.html')) throw new Error(`${root} is not a finished build`);
  const headers = securityHeaders({ apiOrigin, storageOrigin, trackerOrigin, secure });

  const find = (path) => {
    if (path === '/') return { file: files.get('/index.html'), status: 200 };
    const exact = files.get(path);
    // Prerendered pages answer at their public address only.
    if (exact && !path.endsWith('.html')) return { file: exact, status: 200 };
    const page = files.get(`${path}/index.html`);
    if (page) return { file: page, status: 200 };
    // The app finds its own way below these two, and says so itself when there is no such page.
    const area = /^\/(app|admin)\//.exec(path)?.[1];
    if (area && files.has(`/${area}/index.html`)) return { file: files.get(`/${area}/index.html`), status: 200 };
    if (devPages && path.startsWith('/dev/') && files.has('/dev.html'))
      return { file: files.get('/dev.html'), status: 200 };
    return { file: files.get('/404.html'), status: 404 };
  };

  return createServer((req, res) => {
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    // Only looked up in a map of known files, so a crafted path cannot reach the disk.
    const [path, query] = req.url.split('?', 2);
    if (path === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end('ok');
      return;
    }
    // Only to a page we have, so the address a visitor sends can never choose where they end up.
    const page = path.replace(/\/+$/, '');
    if (page !== path && page && files.has(`${page}/index.html`)) {
      res.writeHead(308, { Location: query ? `${page}?${query}` : page }).end();
      return;
    }
    const { file, status } = find(path);
    const accepts = String(req.headers['accept-encoding'] ?? '');
    const encoding = file.br && /\bbr\b/.test(accepts) ? 'br' : file.gzip && /\bgzip\b/.test(accepts) ? 'gzip' : null;
    const body = encoding ? file[encoding] : file.body;
    const etag = encoding ? file.etag.replace(/"$/, `-${encoding}"`) : file.etag;
    res.setHeader('ETag', etag);
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader(
      'Cache-Control',
      path.startsWith('/assets/') && status === 200
        ? 'public, max-age=31536000, immutable'
        : path.startsWith('/fonts/')
          ? 'public, max-age=604800'
          : 'no-cache',
    );
    if (status === 200 && req.headers['if-none-match'] === etag) {
      res.writeHead(304).end();
      return;
    }
    if (encoding) res.setHeader('Content-Encoding', encoding);
    res.writeHead(status, { 'Content-Type': file.type, 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {
    PORT = '5173',
    HOST = '127.0.0.1',
    WEB_ROOT = 'apps/web/dist',
    API_ORIGIN,
    STORAGE_ORIGIN,
    ERROR_TRACKER_ORIGIN,
    APP_ENV,
  } = process.env;
  if (!API_ORIGIN || !STORAGE_ORIGIN || !['local', 'ci', 'staging', 'production'].includes(APP_ENV ?? '')) {
    console.error('Set API_ORIGIN, STORAGE_ORIGIN and APP_ENV (local, ci, staging or production).');
    process.exit(1);
  }
  const live = APP_ENV === 'staging' || APP_ENV === 'production';
  const server = await createWebServer({
    root: WEB_ROOT,
    apiOrigin: new URL(API_ORIGIN).origin,
    storageOrigin: new URL(STORAGE_ORIGIN).origin,
    trackerOrigin: ERROR_TRACKER_ORIGIN ? new URL(ERROR_TRACKER_ORIGIN).origin : '',
    secure: live,
    devPages: APP_ENV !== 'production',
  });
  server.listen(Number(PORT), HOST, () =>
    console.log(JSON.stringify({ level: 'info', service: 'web', event: 'server.started', port: Number(PORT) })),
  );
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
      server.closeIdleConnections();
    });
  }
}
