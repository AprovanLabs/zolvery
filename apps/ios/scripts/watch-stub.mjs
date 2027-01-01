// Stands in front of a local development server for the Apple Watch app's tests and
// recordings. Games come from the real server. This adds what tests and captures need:
//   node scripts/watch-stub.mjs <port> <server origin>
// POST /stub with any of:
//   { "reset": true }
//   { "matches": true }                  two matches for the key below, _table_demo1 and
//                                        _table_demo2. Real ones when the server runs with
//                                        ZOLVERY_FLAGS=zolvery-widget-matches, else made up.
//   { "forfeit": true }                  the friend in the first real match gives up
//   { "only": ["tic-tac-toe"] }          lists only these games, in this order
//   { "stages": true }                   answers grids as stages, as a watch server would
//   { "fail": 503 }                      fails every widget request with this status
//   { "prepare": { "four-in-a-row": 8 } }      the next game starts this many moves in
//   { "prepare": { "four-in-a-row": "win" } }  the next game is one move from a win
//   { "prepare": { "four-in-a-row": "win3" } } the next game is won in three moves
//   { "prepare": { "carryover": "run3" } }     the next three taps make moves
//   { "prepare": { "carryover": "run3@6" } }   the same, six moves in
//   { "reuse": true }                    until the stub ends, preparing the same thing again
//                                        gives the same game at once
// GET /stub reports the room the watch asked for and, in `next`, the move each prepared
// win or run expects, with how many of those were `taken`. POST { "games": true } adds the
// games on offer.
import http from 'node:http';

const port = Number(process.argv[2]);
const upstream = process.argv[3];
const KEY = 'watchstubwatchstubwatchstubwatchstubwatch00';

const FITS = ['four-in-a-row', 'tic-tac-toe'];
const MATCHES = [
  {
    id: 'demo1',
    slug: 'four-in-a-row',
    friend: 'Sam',
    moves: 5,
    // Whoever opens, nobody is near a win.
    mine: [3, 1, 5, 3, 4],
    theirs: [2, 4, 3, 6, 0, 2],
    answers: [5, 1, 6],
  },
  {
    id: 'demo2',
    slug: 'tic-tac-toe',
    friend: 'Priya',
    moves: 1,
    waits: true,
    mine: [4],
    theirs: [0],
  },
];

let o = {};
let prepared = {};
let matches = new Map();
let room = null;

/** The real matches under way: the player's key and each table by its alias. */
let real = null;
let people = null;
let earlier = [];

/** Asks the server, again while it is busy, as a slow machine can be. */
async function ask(path, body, key) {
  for (let tries = 0; ; tries++) {
    const began = Date.now();
    const r = await askOnce(path, body, key);
    const took = Date.now() - began;
    if (r.status >= 429 || took > 2000) console.error(`${path}: ${r.status} after ${took} ms`);
    if (r.status !== 503 || tries === 5) return r;
    await new Promise((done) => setTimeout(done, 400 * (tries + 1)));
  }
}
async function askOnce(path, body, key) {
  const r = await fetch(upstream + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
      'x-zolvery-widget': '3',
      ...(key && { authorization: `Bearer ${key}` }),
    },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
}
const play = async (slug, body = {}) => {
  const r = await ask(`/api/widgets/${slug}`, { surface: 'watch', ...(room && { room }), ...body });
  if (r.status !== 200) throw new Error(`${slug}: ${r.status}`);
  return r.body;
};

/** The moves a board offers, one for each column where columns move whole. */
function moves(s) {
  if (s.stage)
    return s.stage.spots
      .filter((p) => p.cell !== undefined && p.crown !== false)
      .map((p) => p.cell);
  return s.rows === 6 && s.cols === 7 ? [...new Set(s.taps.map((t) => t % 7))] : s.taps;
}
const still = ({ before, wait, ...s }) => s;

/** A tap that makes a move, passing over those that only select or do nothing. The main
 * move goes first half the time, since taking it every time can end a game early. */
async function onward(slug, s) {
  const main = s.stage?.spots.find((p) => p.main && p.cell !== undefined)?.cell;
  const rest = moves(s)
    .filter((c) => c !== main)
    .map((c) => [c, Math.random()])
    .sort((a, b) => a[1] - b[1])
    .map(([c]) => c);
  let other = null;
  const order = main === undefined ? rest : Math.random() < 0.5 ? [main, ...rest] : [...rest, main];
  for (const cell of order.slice(0, 12)) {
    const n = await play(slug, { token: s.token, cell });
    if (!n.feel) return { s, cell, n };
    if (n.feel === 'select') other ??= { s, cell, n };
  }
  return other;
}

async function advance(slug, n) {
  for (let tries = 0; ; tries++) {
    let s = await play(slug);
    for (let i = 0; i < n && !s.over && moves(s).length; i++) {
      const step = await onward(slug, s);
      if (!step) break;
      s = step.n;
    }
    if (!s.over || tries > 20) return still(s);
  }
}

/** `n` real moves from `from` moves in, or earlier in a short game, none of which ends it. */
async function running(slug, n, from) {
  for (let tries = 0; tries < 20; tries++) {
    let s = await advance(slug, tries < 8 ? from : Math.floor(from / 2 ** (tries - 7)));
    const line = [];
    while (line.length < n && !s.over) {
      const step = await onward(slug, s);
      if (!step || step.n.over) break;
      line.push(step);
      s = step.n;
    }
    if (line.length === n) return line;
  }
  throw new Error(`Found no ${n} moves in ${slug}`);
}

/** Moves nearer the middle of a grid first, with some chance mixed in. */
function likeliest(s) {
  const all = moves(s);
  const off = (c) =>
    s.stage ? 0 : Math.abs((c % s.cols) - (s.cols - 1) / 2) / s.cols + Math.random() * 0.4;
  return all
    .map((c) => [c, off(c) + Math.random() * 0.1])
    .sort((a, b) => a[1] - b[1])
    .map(([c]) => c);
}

/** Wins found so far, which serve again since the stub plays them back. */
const wins = new Map();

/** A run of real moves that ends in a win, drawn for the room the watch asked for. */
async function winning(slug, n) {
  let known = wins.get(slug);
  if (!known || known.line.length < n) {
    known = { line: await search(slug, n), room: String(room) };
    wins.set(slug, known);
  }
  const line = known.line.slice(-n);
  if (known.room === String(room)) return line;
  const out = [];
  let s = await play(slug, { token: line[0].s.token });
  for (const { cell } of line) {
    const next = await play(slug, { token: s.token, cell });
    out.push({ s, cell, n: next });
    s = next;
  }
  return out;
}

async function search(slug, n) {
  let left = 2500;
  const until = Date.now() + 90_000;
  while (left > 0 && Date.now() < until) {
    left--;
    try {
      let s = await play(slug);
      const line = [];
      while (!s.over && left > 0 && line.length < 60) {
        let onward = null;
        for (const cell of likeliest(s).slice(0, 12)) {
          left--;
          const next = await play(slug, { token: s.token, cell });
          if (next.won) {
            if (line.length + 1 >= n) return [...line, { s, cell, n: next }];
            break;
          }
          if (!next.over && !next.feel) onward ??= { s, cell, n: next };
          if (onward && line.length < 2) break;
        }
        if (!onward) break;
        line.push(onward);
        s = onward.n;
      }
    } catch (e) {
      // A slow machine gives up on some moves. Try another game.
      if (!String(e).endsWith('503')) throw e;
    }
  }
  throw new Error(`Found no win in ${slug}`);
}

function staged(p) {
  if (!o.stages || p.stage) return p;
  const columns = p.rows === 6 && p.cols === 7;
  const spots = p.over
    ? [{ r: [0, 0, p.cols, p.rows], again: true, main: true, label: 'Play again' }]
    : columns
      ? [...new Set(p.taps.map((t) => t % p.cols))].map((c) => ({
          r: [c, 0, 1, p.rows],
          cell: c,
          label: `Column ${c + 1}`,
        }))
      : p.taps.map((t) => ({
          r: [t % p.cols, Math.floor(t / p.cols), 1, 1],
          cell: t,
          label: p.labels[t],
        }));
  return { ...p, stage: { w: p.cols, h: p.rows, hideBar: true, spots } };
}
const shaped = (s) => (s.before ? { ...staged(s), before: staged(s.before) } : staged(s));

/** A player signed in to the development server, with a widget key. */
async function signIn(name, terms) {
  const jar = new Map();
  const call = async (path, body) => {
    const r = await fetch(upstream + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'manual',
      headers: {
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
    for (const c of r.headers.getSetCookie()) {
      const [k, ...v] = c.split(';')[0].split('=');
      jar.set(k, v.join('='));
    }
    if (r.status >= 400) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    return r.status >= 300 ? r.headers.get('location') : r.json();
  };
  const state = new URL(await call('/api/auth/signin'), upstream).searchParams.get('state');
  await call(
    `/api/auth/callback?${new URLSearchParams({ state, code: `watch-${name.toLowerCase()}` })}`,
  );
  await call('/api/account/terms', { version: terms });
  // A returning player already has the name.
  await call('/api/account/name', { name }).catch(() => {});
  const { key } = await call('/api/widget-key', {});
  return { call, key };
}

/** Moves for `who` at a real table, if it is their turn. */
async function move(who, table, cell) {
  const path = `/api/widgets/_table_${table}`;
  const { status, body: s } = await ask(path, { surface: 'watch' }, who.key);
  if (status !== 200) throw new Error(`${path}: ${status}`);
  const all = moves(s);
  if (s.over || !all.length) return false;
  const pick = all.includes(cell) ? cell : all[Math.floor(all.length / 2)];
  const r = await ask(path, { surface: 'watch', token: s.token, cell: pick }, who.key);
  if (r.status !== 200) throw new Error(`${path}: ${r.status}`);
  return true;
}

async function seat() {
  const catalog = await (await fetch(`${upstream}/api/app/catalog`)).json();
  if (!catalog.widget?.keys) return null;
  people ??= await Promise.all(
    ['Alex', ...MATCHES.map((m) => m.friend)].map((n) => signIn(n, catalog.terms)),
  );
  const [me, ...friends] = people;
  const tables = new Map();
  // A player may hold only a few tables open, and finished ones are listed before waiting ones.
  for (const { id, match } of earlier) {
    await me.call(`/api/tables/${id}/forfeit`, { match }).catch(() => {});
    await me.call(`/api/tables/${id}/leave`, {}).catch(() => {});
  }
  earlier = [];
  for (const [i, m] of MATCHES.entries()) {
    const friend = friends[i];
    const { id } = await me.call('/api/tables', { game: m.slug, pace: 'unhurried' });
    const { match } = await friend.call(`/api/tables/${id}/join`, {});
    earlier.push({ id, match: match.id });
    const mine = [...m.mine];
    const theirs = [...m.theirs];
    while (mine.length) {
      if (await move(me, id, mine[0])) mine.shift();
      else if (await move(friend, id, theirs.shift())) continue;
      else break;
    }
    await move(m.waits ? me : friend, id, theirs.shift());
    tables.set(`_table_${m.id}`, { id, match: match.id, friend, answers: [...(m.answers ?? [])] });
  }
  return { key: me.key, tables };
}

/** A real match under its alias. The friend answers on the next look. */
async function seated(slug, t, body) {
  if (t.owes && body.token && body.cell === undefined) {
    t.owes = false;
    await move(t.friend, t.id, t.answers.shift());
  }
  const r = await ask(`/api/widgets/_table_${t.id}`, body, real.key);
  if (r.status !== 200 || !r.body.game) return r;
  if (body.cell !== undefined && r.body.up === 1) t.owes = true;
  return { status: 200, body: { ...r.body, game: { ...r.body.game, slug } } };
}

async function match(m) {
  if (!matches.has(m.id))
    matches.set(m.id, { s: await advance(m.slug, m.moves), waits: !!m.waits });
  return matches.get(m.id);
}
function shown(m, { s, waits }) {
  const out = {
    ...s,
    game: { ...s.game, slug: `_table_${m.id}`, path: `/table/${m.id}` },
    title: `vs ${m.friend}`,
    refresh: 1800,
    action: null,
  };
  delete out.before;
  delete out.wait;
  if (s.over) {
    out.result = s.won ? 'You won' : s.winner === 1 ? `${m.friend} won` : 'Draw';
    out.action = { id: 'rematch', icon: 'again', label: 'Rematch', strong: true };
  } else if (waits) {
    Object.assign(out, {
      taps: [],
      up: 1,
      status: `Waiting for ${m.friend}`,
    });
    if (out.stage) out.stage = { ...out.stage, spots: [] };
  } else {
    out.status = `Your turn against ${m.friend}`;
  }
  return shaped(out);
}

const only = (games) =>
  o.only
    ? [
        ...games.filter((g) => g.slug.startsWith('_')),
        ...o.only.flatMap((slug) => games.filter((g) => g.slug === slug)),
      ]
    : games;

async function list(keyed) {
  if (real && keyed) {
    const r = await ask('/api/widgets?surface=watch', undefined, real.key);
    if (r.status !== 200) return r;
    const alias = new Map([...real.tables].map(([a, t]) => [`_table_${t.id}`, a]));
    const games = r.body.games.flatMap((g) =>
      alias.has(g.slug)
        ? [{ ...g, slug: alias.get(g.slug) }]
        : g.slug.startsWith('_table_')
          ? []
          : [g],
    );
    return { status: 200, body: { ...r.body, games: only(games) } };
  }
  const r = await ask('/api/widgets?surface=watch');
  if (r.status !== 200) return r;
  let games = r.body.games;
  let surface = r.body.surface;
  if (o.stages && !surface) {
    games = games.filter((g) => FITS.includes(g.slug));
    surface = 'watch';
  }
  if (o.matches && keyed) {
    const section = 'Against the computer';
    const mine = [];
    for (const m of MATCHES) {
      const g = games.find((g) => g.slug === m.slug);
      if (!g) continue;
      const now = await match(m);
      const turn = !now.waits && !now.s.over;
      mine.push({
        ...g,
        slug: `_table_${m.id}`,
        name: `${g.name} with ${m.friend}`,
        path: `/table/${m.id}`,
        subtitle: now.s.over
          ? shown(m, now).result
          : turn
            ? 'Your turn'
            : `Waiting for ${m.friend}`,
        section: 'Your games',
        ...(turn && surface && { strong: true }),
      });
    }
    games = [...mine, ...games.map((g) => ({ ...g, section: g.section ?? section }))];
  }
  return { status: 200, body: { v: 1, ...(surface && { surface }), games: only(games) } };
}

async function game(slug, body) {
  if (body.room) room = body.room;
  const t = real?.tables.get(slug);
  if (t) return seated(slug, t, body);
  const m = o.matches && MATCHES.find((m) => `_table_${m.id}` === slug);
  if (m) {
    if (body.action === 'rematch') matches.set(m.id, { s: await play(m.slug), waits: false });
    const now = await match(m);
    if (body.cell !== undefined && !now.waits) {
      const next = await play(m.slug, { token: now.s.token, cell: body.cell });
      now.s = still(next);
      // The friend answers on the next look.
      if (!next.over && next.before) {
        now.waits = true;
        now.later = now.s;
        now.s = { ...now.s, ...next.before };
      }
    } else if (body.token && now.later) {
      now.s = now.later;
      now.later = null;
      now.waits = false;
    } else if (body.token && body.cell === undefined) {
      return { status: 200, body: { v: 1, same: true, refresh: 1800 } };
    }
    return { status: 200, body: shown(m, now) };
  }
  let ready = prepared[slug];
  if (ready && !body.token) {
    // Starting over after a prepared win or run gives a fresh game.
    if (ready.line.length && ready.at === ready.line.length) {
      delete prepared[slug];
      ready = null;
    } else {
      ready.at = 0;
      return { status: 200, body: shaped(ready.start) };
    }
  }
  // Whatever was tapped, a prepared win goes on as planned.
  const step = ready?.line[ready.at];
  if (step && body.cell !== undefined) {
    ready.at++;
    return { status: 200, body: shaped(step.n) };
  }
  const r = await ask(`/api/widgets/${slug}`, body);
  return r.status === 200 && r.body.image ? { status: 200, body: shaped(r.body) } : r;
}

async function control(c) {
  if (c.reset) [o, prepared, matches, real] = [{}, {}, new Map(), null];
  for (const k of ['matches', 'stages', 'fail', 'only']) if (k in c) o[k] = c[k];
  if ('matches' in c) {
    o.matches = false;
    real = c.matches && !o.stages ? await seat() : null;
    o.matches = c.matches;
  }
  if (c.forfeit && real) {
    const t = real.tables.get('_table_demo1');
    t.owes = false;
    await t.friend.call(`/api/tables/${t.id}/forfeit`, { match: t.match });
  }
  if (c.reuse) made ??= new Map();
  for (const [slug, how] of Object.entries(c.prepare ?? {})) {
    const name = `${slug} ${how}`;
    const game = made?.get(name) ?? (await prepare(slug, how));
    made?.set(name, game);
    prepared[slug] = { ...game, at: 0 };
  }
}

/** Games prepared before, when asked to reuse them. */
let made = null;

async function prepare(slug, how) {
  const win = /^win(\d*)$/.exec(how);
  const run = /^run(\d+)(?:@(\d+))?$/.exec(how);
  if (!win && !run) return { start: await advance(slug, Number(how)), line: [] };
  const line = run
    ? await running(slug, Number(run[1]), Number(run[2] ?? 0))
    : await winning(slug, Number(win[1]) || 1);
  return { start: still(line[0].s), line };
}

const json = (res, status, v) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(v));
};

http
  .createServer(async (req, res) => {
    try {
      const parts = [];
      for await (const p of req) parts.push(p);
      const raw = Buffer.concat(parts).toString();
      const body = raw ? JSON.parse(raw) : {};
      const path = new URL(req.url, 'http://stub').pathname;
      const auth = req.headers.authorization;
      if (path === '/stub') {
        await control(body);
        const next = {};
        let taken = 0;
        for (const [slug, p] of Object.entries(prepared)) {
          taken += p.at;
          if (p.line[p.at]) next[slug] = p.line[p.at].cell;
        }
        let games;
        if (body.games) {
          const r = await ask('/api/widgets?surface=watch');
          games = (r.body.games ?? [])
            .map((g) => g.slug)
            .filter((g) => r.body.surface || FITS.includes(g));
        }
        return json(res, 200, { key: KEY, real: !!real, room, next, taken, games });
      }
      if (path.startsWith('/api/widgets')) {
        if (o.fail) return json(res, o.fail, { error: 'Stub' });
        if (auth && auth !== `Bearer ${KEY}`) return json(res, 401, { error: 'Bad key' });
        const r =
          path === '/api/widgets' ? await list(!!auth) : await game(path.split('/')[3], body);
        return json(res, r.status, r.body);
      }
      const r = await fetch(upstream + req.url);
      res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'text/plain' });
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      console.error(e);
      json(res, 500, { error: String(e) });
    }
  })
  .listen(port, '127.0.0.1');
