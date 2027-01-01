// Steps of deploy/smoke.sh, run with Node inside a container.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const [step, ...args] = process.argv.slice(2);
const base = process.env.BASE ?? 'http://zolvery:3700';
const origin = 'https://smoke.zolvery.test';
const players = Array.from({ length: 8 }, (_, i) => `smoke${i}`);
const secret = (id) => id.padEnd(43, 'x');

async function call(path, body, who, client) {
  const headers = { origin, 'content-type': 'application/json' };
  // Stands in for the proxy, so each simulated browser has its own address.
  if (client) headers['x-forwarded-for'] = client;
  if (who) headers.cookie = `__Host-zolvery_session=${secret(who)}`;
  const res = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text };
}
async function ok(path, body, who) {
  const r = await call(path, body, who);
  assert.equal(r.status, 200, `${path}: ${r.status} ${r.text.slice(0, 300)}`);
  return JSON.parse(r.text);
}

async function play(who, game) {
  let m = await ok('/api/matches', { game, fresh: true }, who);
  for (let i = 0; i < 40 && m.status === 'open'; i++) {
    const move = m.observation.state.pot >= 10 ? ['hold'] : ['roll'];
    m = (await ok(`/api/matches/${m.id}/moves`, { move, seq: m.observation.seq }, who)).match;
  }
  assert.equal(m.status, 'finished');
  return m;
}

const steps = {
  // Without the built tiles the server would draw every one after a deploy.
  tiles() {
    const index = JSON.parse(readFileSync('/app/games/index.json', 'utf8'));
    const built = index.filter((g) => g.tile);
    assert.ok(built.length > 0, 'no widget tiles were built');
    for (const g of built) {
      const png = readFileSync(`/app/games/${g.version}/tile.png`);
      const digest = createHash('sha256').update('image/png').update(png).digest('hex');
      assert.equal(digest.slice(0, 16), g.tile, `the widget tile of ${g.slug}`);
    }
  },

  // Stands in for signing in through Cognito.
  seed() {
    const db = new DatabaseSync('/data/zolvery.db', { timeout: 5000 });
    for (const id of players) {
      db.prepare(
        `INSERT INTO players (id, subject, email, name, name_key, named, maker, created)
         VALUES (?, ?, ?, ?, ?, 1, 1, ?)`,
      ).run(id, `smoke:${id}`, `${id}@example.test`, id, id, Date.now());
      db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(
        createHash('sha256').update(secret(id)).digest('base64url'),
        id,
        Date.now() + 3600_000,
      );
    }
    db.prepare('UPDATE players SET moderator = 1 WHERE id = ?').run(players[1]);
    db.close();
  },

  async site() {
    for (const id of players) {
      const { actor } = await ok('/api/session', undefined, id);
      if (actor.terms) await ok('/api/account/terms', { version: actor.terms.version }, id);
    }
    assert.deepEqual(await ok('/health'), { ok: true });
    const home = await call('/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.match(home.text, /og:image/);
    assert.equal((await call('/preview/site.png')).headers.get('content-type'), 'image/png');
    const [listed] = (await ok('/api/widgets')).games;
    const tile = await call(listed.icon);
    assert.equal(tile.headers.get('content-type'), 'image/png');
    assert.match(tile.headers.get('cache-control'), /immutable/);
    const [game] = await ok('/api/games');
    const embed = await call(`/embed/${game.slug}`);
    assert.match(embed.headers.get('content-security-policy'), /frame-ancestors \*/);
    const frame = await call(`/f/${game.version}?embed=1`);
    assert.match(frame.headers.get('content-security-policy'), /frame-ancestors \*/);
    assert.equal((await call('/sw.js')).status, 200);
    await ok('/.well-known/assetlinks.json');
    const cross = await fetch(`${base}/api/matches`, {
      method: 'POST',
      headers: { origin: 'https://evil.test', 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(cross.status, 403);
  },

  async publish() {
    const who = players[0];
    const draft = await ok('/api/maker/games', { template: 'dice' }, who);
    const at = `/api/maker/games/${draft.id}`;
    const icon =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>';
    const { seq } = await ok(
      at,
      { seq: draft.seq, files: { ...draft.files, 'icon.svg': icon } },
      who,
    );
    const began = Date.now();
    const out = await ok(`${at}/publish`, { seq }, who);
    assert.ok(out.ok, JSON.stringify(out.report));
    console.error(`Published in ${Date.now() - began} ms`);
    assert.equal((await call(`/api/games/${out.slug}`)).status, 404);

    const sent = await ok(`${at}/submit`, { seq }, who);
    assert.ok(sent.ok, JSON.stringify(sent.report));
    const review = `/api/review/${sent.submission.id}`;
    const { stamp } = await ok(review, undefined, players[1]);
    const checked = ['fun', 'clear', 'phone', 'fits'];
    await ok(review, { decision: 'approved', checked, stamp }, players[1]);
    console.error(`Reviewed in ${Date.now() - began} ms`);
    const m = await play(who, out.slug);
    console.log(`${draft.id} ${out.slug} ${m.id} ${m.version}`);
  },

  async live(slug) {
    const table = await ok('/api/tables', { game: slug }, players[0]);
    const ws = new WebSocket(`${base.replace('http', 'ws')}/api/live?table=${table.id}`, {
      headers: { origin, cookie: `__Host-zolvery_session=${secret(players[0])}` },
    });
    const got = [];
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No answer on /api/live')), 10_000);
      ws.onerror = () => reject(new Error('The WebSocket on /api/live failed'));
      ws.onmessage = ({ data }) => {
        got.push(data);
        if (data !== 'pong') return ws.send('ping');
        clearTimeout(timer);
        resolve();
      };
    });
    assert.equal(JSON.parse(got[0]).id, table.id);
    ws.close();
    await ok(`/api/tables/${table.id}/leave`, {}, players[0]);
  },

  async load(slug) {
    const games = await ok('/api/games');
    const pages = ['/', '/api/games', '/api/session', ...games.map((g) => `/f/${g.version}`)];
    const statuses = {};
    const browse = async (n) => {
      for (let i = 0; i < 25; i++) {
        const { status } = await call(
          pages[(n + i) % pages.length],
          undefined,
          undefined,
          `192.0.2.${n + 1}`,
        );
        statuses[status] = (statuses[status] ?? 0) + 1;
      }
    };
    // A built-in game whose checks take a while.
    const draft = await ok('/api/remix/yacht-dice', {}, players[1]);
    const began = Date.now();
    await Promise.all([
      ...Array.from({ length: 40 }, (_, n) => browse(n)),
      ...players.slice(2).map((p) => play(p, slug)),
      // Submitting runs the ordinary checks and then the longer ones for review.
      ok(`/api/maker/games/${draft.id}/submit`, { seq: draft.seq }, players[1]).then((r) =>
        assert.ok(r.ok, JSON.stringify(r.report)),
      ),
    ]);
    console.error(`Load in ${Date.now() - began} ms: ${JSON.stringify(statuses)}`);
    for (const s of Object.keys(statuses)) assert.ok(s === '200' || s === '503', `status ${s}`);
  },

  async remove(id, slug) {
    await ok(`/api/maker/games/${id}/delete`, {}, players[0]);
    assert.equal((await call(`/api/games/${slug}`)).status, 404);
  },

  // Stands in for an account deletion, which needs Cognito.
  forget() {
    const entry = { at: Date.now(), kind: 'account', key: players[7], value: 'deleted' };
    appendFileSync('/data/deletions.jsonl', `${JSON.stringify(entry)}\n`);
  },

  async restored(id, slug, match, version) {
    assert.equal((await call('/api/account', undefined, players[7])).status, 401);
    assert.equal((await ok(`/api/games/${slug}`)).version, version);
    assert.equal((await call(`/g/${version}/rules.js`)).status, 200);
    assert.equal((await call(`/f/${version}`)).status, 200);
    await ok(`/api/maker/games/${id}/versions/1`, undefined, players[0]);
    assert.equal((await ok(`/api/matches/${match}`, undefined, players[0])).status, 'finished');
    await ok(`/api/games/${slug}/boards`);
  },
};

await steps[step](...args);
