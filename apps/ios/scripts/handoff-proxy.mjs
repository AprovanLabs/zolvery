// Stands in for the server's side of the sign-in handoff, in front of a local
// development server, so UI tests can drive the system sign-in sheet.
//   node scripts/handoff-proxy.mjs <port> <server origin>
import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';

const port = Number(process.argv[2]);
const upstream = new URL(process.argv[3]);
const CALLBACK = 'app.aprovan.zolvery://signin';
const SHAPE = /^[A-Za-z0-9_-]{43}$/;
const tickets = new Map();
const codes = new Map();
const seen = { starts: 0, sheets: 0, finished: 0, refused: 0, leaked: 0 };

const token = () => randomBytes(32).toString('base64url');
const challengeOf = (v) => createHash('sha256').update(v, 'ascii').digest('base64url');
const cookies = (header = '') =>
  Object.fromEntries(
    header
      .split(';')
      .map((c) => c.trim().split(/=(.*)/s))
      .filter(([k, v]) => k && v !== undefined),
  );
const jar = (o) =>
  Object.entries(o)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
const inApp = (req) => (req.headers['user-agent'] ?? '').includes('ZolveryHandoff/1');

function ask(path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request(
      { host: upstream.hostname, port: upstream.port, path, method, headers },
      (res) => {
        const parts = [];
        res.on('data', (d) => parts.push(d));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(parts).toString(),
          }),
        );
      },
    );
    r.on('error', reject);
    r.end(body);
  });
}

const go = (res, to, extra = {}) => {
  res.writeHead(302, { location: to, 'cache-control': 'no-store', ...extra });
  res.end();
};
const json = (res, v, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(v));
};

/** Keeps the server's flow aside and answers with a ticket for the sheet. */
function ticket(req, reply, to, kind = 'signin') {
  const id = token();
  const held = cookies(req.headers.cookie);
  const session = held.zolvery_session ?? '';
  for (const c of reply.headers['set-cookie'] ?? []) Object.assign(held, cookies(c.split(';')[0]));
  const state = new URL(to, upstream).searchParams.get('state');
  tickets.set(id, { held, session, state, kind });
  seen.starts++;
  return `/api/auth/handoff?ticket=${id}`;
}

async function settle(res, id, who, partly) {
  const t = tickets.get(id);
  tickets.delete(id);
  if (!t?.challenge) return go(res, `${CALLBACK}?error=expired`);
  const q = new URLSearchParams({ state: t.state, code: who });
  const r = await ask(`/api/auth/callback?${q}`, { headers: { cookie: jar(t.held) } });
  const code = token();
  if (partly) r.headers.location = '/signin?done=partial';
  codes.set(code, { ...t, reply: r });
  go(res, `${CALLBACK}?code=${code}`);
}

function forward(req, res) {
  const r = http.request(
    {
      host: upstream.hostname,
      port: upstream.port,
      path: req.url,
      method: req.method,
      headers: req.headers,
    },
    (up) => {
      res.writeHead(up.statusCode, up.headers);
      up.pipe(res);
    },
  );
  r.on('error', () => res.destroy());
  res.on('close', () => r.destroy());
  req.pipe(r);
}

async function handle(req, res) {
  const url = new URL(req.url, upstream);
  const q = url.searchParams;
  const plain = { ...req.headers };
  delete plain['accept-encoding'];
  // This stand-in does the handoff, even in front of a server that could.
  if (plain['user-agent'])
    plain['user-agent'] = plain['user-agent'].replace(' ZolveryHandoff/1', '');
  switch (url.pathname) {
    case '/__handoff':
      return json(res, seen);
    case '/api/auth/signin':
    case '/api/auth/finish': {
      if (!inApp(req)) return forward(req, res);
      const r = await ask(req.url, { headers: plain });
      if (!r.headers.location) return json(res, { error: r.body }, r.status);
      return go(res, ticket(req, r, r.headers.location, url.pathname.split('/').pop()));
    }
    case '/api/account/delete': {
      if (!inApp(req)) return forward(req, res);
      const parts = [];
      for await (const d of req) parts.push(d);
      const r = await ask(req.url, { method: 'POST', headers: plain, body: Buffer.concat(parts) });
      if (r.status !== 200) return json(res, JSON.parse(r.body), r.status);
      return json(res, { to: ticket(req, r, JSON.parse(r.body).to, 'delete') });
    }
    case '/api/auth/handoff': {
      if (inApp(req)) seen.leaked++;
      const id = q.get('ticket');
      const t = tickets.get(id);
      const challenge = q.get('challenge') ?? '';
      if (!t || !SHAPE.test(challenge)) return go(res, `${CALLBACK}?error=expired`);
      t.challenge = challenge;
      seen.sheets++;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><meta name="viewport" content="width=device-width">
<h1>Development sign-in</h1>
<form action="/__handoff/done"><input type="hidden" name="ticket" value="${id}">
<label>Test account <input name="code" value="dev"></label>
<button>Sign in</button></form>
<p><a href="/__handoff/done?ticket=${id}&amp;error=expired">Expire this sign-in</a></p>
${t.kind === 'delete' ? `<p><a href="/__handoff/done?ticket=${id}&amp;code=dev&amp;partly=1">Delete only partly</a></p>` : ''}`);
    }
    case '/__handoff/done': {
      if (q.has('error')) return go(res, `${CALLBACK}?error=expired`);
      const id = q.get('ticket');
      const t = tickets.get(id);
      if (t?.kind === 'finish' && t.challenge) {
        tickets.delete(id);
        const code = token();
        const reply = { headers: { location: '/signin?done=deleted' } };
        codes.set(code, { ...t, reply });
        return go(res, `${CALLBACK}?code=${code}`);
      }
      return settle(res, q.get('ticket'), q.get('code') ?? '', q.has('partly'));
    }
    case '/api/auth/handoff/finish': {
      const code = q.get('code');
      const c = codes.get(code);
      codes.delete(code);
      const session = cookies(req.headers.cookie).zolvery_session ?? '';
      if (!c || challengeOf(q.get('verifier') ?? '') !== c.challenge || session !== c.session) {
        seen.refused++;
        return go(res, '/signin?error=expired');
      }
      seen.finished++;
      return go(res, c.reply.headers.location, {
        'set-cookie': c.reply.headers['set-cookie'] ?? [],
      });
    }
    default:
      return forward(req, res);
  }
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(e);
    res.destroy();
  });
});
server.on('upgrade', (req, socket, head) => {
  const up = net.connect(Number(upstream.port), upstream.hostname, () => {
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2)
      lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    up.write(`${lines.join('\r\n')}\r\n\r\n`);
    up.write(head);
    up.pipe(socket).pipe(up);
  });
  up.on('error', () => socket.destroy());
  socket.on('error', () => up.destroy());
  socket.on('close', () => up.destroy());
});
server.listen(port, '127.0.0.1');
