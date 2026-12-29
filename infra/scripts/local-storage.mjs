/**
 * Object storage for computers without Docker. It knows the few S3 calls TARQ makes and keeps files in memory.
 * It checks no signatures, so it listens only on this computer and is never used for a deployment.
 */
import { createServer } from 'node:http';

const TOTAL_LIMIT = 256 * 1024 * 1024;
const xml = (res, body) =>
  res.writeHead(200, { 'content-type': 'application/xml' }).end(`<?xml version="1.0"?>${body}`);
const unescape = (text) =>
  text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name]);

/** The rules a real bucket needs too: docs/runbooks/object-storage.md. */
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, PUT, HEAD',
  'access-control-allow-headers': '*',
  'access-control-expose-headers': 'etag, content-length, content-range',
};

/** @param {string | undefined} header @param {number} size */
function rangeOf(header, size) {
  const found = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!found || (!found[1] && !found[2])) return null;
  const start = found[1] ? Number(found[1]) : Math.max(0, size - Number(found[2]));
  const end = found[1] && found[2] ? Math.min(size - 1, Number(found[2])) : size - 1;
  return start <= end ? { start, end } : null;
}

/** @param {{port?: number}} [options] Port 0 picks a free one. */
export async function startStorage({ port = 0 } = {}) {
  const objects = new Map();
  const server = createServer(async (req, res) => {
    Object.entries(CORS).forEach(([name, value]) => res.setHeader(name, value));
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    const { pathname, searchParams } = new URL(req.url, 'http://local');
    const [, , ...rest] = decodeURIComponent(pathname).split('/');
    const key = rest.join('/');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    if (req.method === 'PUT' && key) {
      const used = Array.from(objects.values()).reduce((sum, item) => sum + item.body.length, 0);
      if (used + body.length > TOTAL_LIMIT) return res.writeHead(507).end();
      objects.set(key, { body, type: req.headers['content-type'], at: new Date() });
      return res.writeHead(200, { etag: '"local"' }).end();
    }
    if (req.method === 'POST' && searchParams.has('delete')) {
      const keys = Array.from(body.toString().matchAll(/<Key>([^<]*)<\/Key>/g), ([, found]) => unescape(found));
      keys.forEach((name) => objects.delete(name));
      return xml(res, '<DeleteResult/>');
    }
    if (req.method === 'DELETE' && key) {
      objects.delete(key);
      return res.writeHead(204).end();
    }
    if (!key && searchParams.get('list-type') === '2') {
      const found = Array.from(objects.keys()).filter((name) => name.startsWith(searchParams.get('prefix') ?? ''));
      const items = found
        .map((name) => {
          const at = objects.get(name).at?.toISOString() ?? new Date().toISOString();
          return `<Contents><Key>${name}</Key><LastModified>${at}</LastModified></Contents>`;
        })
        .join('');
      return xml(res, `<ListBucketResult><IsTruncated>false</IsTruncated>${items}</ListBucketResult>`);
    }
    if (!key) return res.writeHead(200).end();
    const object = objects.get(key);
    if (!object)
      return res.writeHead(404, { 'content-type': 'application/xml' }).end('<Error><Code>NoSuchKey</Code></Error>');
    const headers = { 'content-type': object.type, 'accept-ranges': 'bytes' };
    const saved = searchParams.get('response-content-disposition');
    if (saved) headers['content-disposition'] = saved;
    // A player asks for parts. Without them it cannot jump.
    const part = rangeOf(req.headers.range, object.body.length);
    if (part) {
      const { start, end } = part;
      headers['content-range'] = `bytes ${start}-${end}/${object.body.length}`;
      return res.writeHead(206, headers).end(object.body.subarray(start, end + 1));
    }
    return res.writeHead(200, { ...headers, 'content-length': object.body.length }).end(object.body);
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    objects,
    stop: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
