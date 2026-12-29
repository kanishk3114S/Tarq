/**
 * A mail catcher for computers without Docker: it accepts every email and sends none of them on.
 * It listens only on this computer and forgets everything when it stops.
 */
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';

const KEEP = 200;
const listen = (server, port) =>
  new Promise((resolve, reject) =>
    server.once('error', reject).listen(port, '127.0.0.1', () => resolve(server.address().port)),
  );
const escape = (text) => text.replace(/[&<>"]/g, (character) => `&#${character.codePointAt(0)};`);

const decoders = {
  base64: (body) => Buffer.from(body, 'base64').toString('utf8'),
  'quoted-printable': (body) =>
    Buffer.from(
      body
        .replace(/=\r?\n/g, '')
        .replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16))),
      'latin1',
    ).toString('utf8'),
};
function split(raw) {
  const end = raw.indexOf('\r\n\r\n');
  const lines = raw
    .slice(0, end)
    .replace(/\r\n[ \t]+/g, ' ')
    .split('\r\n');
  const headers = Object.fromEntries(
    lines.map((line) => [line.slice(0, line.indexOf(':')).toLowerCase(), line.slice(line.indexOf(':') + 1).trim()]),
  );
  return { headers, body: raw.slice(end + 4) };
}
/** @param {string} raw */
function parse(raw) {
  const { headers, body } = split(raw);
  const boundary = /boundary="?([^";]+)"?/.exec(headers['content-type'] ?? '')?.[1];
  const parts = boundary
    ? body
        .split(`--${boundary}`)
        .slice(1, -1)
        .map((part) => split(part.replace(/^\r\n/, '')))
    : [{ headers, body }];
  const read = (type) => {
    const part = parts.find((item) => (item.headers['content-type'] ?? 'text/plain').startsWith(type));
    if (!part) return '';
    return (decoders[part.headers['content-transfer-encoding']?.toLowerCase()] ?? String)(part.body)
      .replace(/\r\n/g, '\n')
      .trim();
  };
  const { subject = '', to = '', from = '', 'message-id': id = '' } = headers;
  return { id, to, from, subject, headers, text: read('text/plain'), html: read('text/html') };
}

/** @param {{smtpPort?: number, httpPort?: number}} [ports] Port 0 picks a free one. */
export async function startMail({ smtpPort = 0, httpPort = 0 } = {}) {
  const messages = [];
  const sockets = new Set();
  const smtp = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket)).on('error', () => socket.destroy());
    const say = (line) => socket.write(`${line}\r\n`);
    let buffer = '';
    let inData = false;
    say('220 tarq-local');
    socket.setEncoding('latin1').on('data', (chunk) => {
      buffer += chunk;
      for (;;) {
        const mark = inData ? '\r\n.\r\n' : '\r\n';
        const end = buffer.indexOf(mark);
        if (end === -1) return;
        const text = buffer.slice(0, end);
        buffer = buffer.slice(end + mark.length);
        if (inData) {
          inData = false;
          messages.push({
            ...parse(
              Buffer.from(text, 'latin1')
                .toString('utf8')
                .replace(/\r\n\.\./g, '\r\n.'),
            ),
            at: new Date().toISOString(),
          });
          if (messages.length > KEEP) messages.shift();
          say('250 kept');
        } else if (/^DATA/i.test(text)) {
          inData = true;
          say('354 go on');
        } else if (/^QUIT/i.test(text)) {
          say('221 bye');
          socket.end();
        } else say('250 ok');
      }
    });
  });
  const http = createHttpServer((req, res) => {
    if (req.url === '/messages') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(messages));
      return;
    }
    const items = messages
      .toReversed()
      .map(
        ({ to, subject, text, at }) =>
          `<h2>${escape(subject)}</h2><p>${escape(to)}, ${at}</p><pre>${escape(text)}</pre>`,
      );
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'" });
    res.end(
      `<!doctype html><meta http-equiv="refresh" content="3"><title>Local mail</title><h1>Local mail</h1>${items.join('<hr>') || '<p>Nothing yet.</p>'}`,
    );
  });
  const [smtpAt, httpAt] = await Promise.all([listen(smtp, smtpPort), listen(http, httpPort)]);
  return {
    smtpUrl: `smtp://127.0.0.1:${smtpAt}`,
    url: `http://127.0.0.1:${httpAt}`,
    messages,
    stop: () => {
      sockets.forEach((socket) => socket.destroy());
      http.closeAllConnections();
      return Promise.all([smtp, http].map((server) => new Promise((resolve) => server.close(resolve))));
    },
  };
}
