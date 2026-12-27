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

/** @param {{port?: number}} [options] Port 0 picks a free one. */
export async function startStorage({ port = 0 } = {}) {
  const objects = new Map();
  const server = createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url, 'http://local');
    const [, , ...rest] = decodeURIComponent(pathname).split('/');
    const key = rest.join('/');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    if (req.method === 'PUT' && key) {
      const used = Array.from(objects.values()).reduce((sum, item) => sum + item.body.length, 0);
      if (used + body.length > TOTAL_LIMIT) return res.writeHead(507).end();
      objects.set(key, { body, type: req.headers['content-type'] });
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
      const items = found.map((name) => `<Contents><Key>${name}</Key></Contents>`).join('');
      return xml(res, `<ListBucketResult><IsTruncated>false</IsTruncated>${items}</ListBucketResult>`);
    }
    if (!key) return res.writeHead(200).end();
    const object = objects.get(key);
    if (!object)
      return res.writeHead(404, { 'content-type': 'application/xml' }).end('<Error><Code>NoSuchKey</Code></Error>');
    return res.writeHead(200, { 'content-type': object.type, 'content-length': object.body.length }).end(object.body);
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
