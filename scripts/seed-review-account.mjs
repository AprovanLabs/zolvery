#!/usr/bin/env node
// Prepares the accounts app store reviewers use. Safe to rerun to refresh them.
// Run it close to submission, and again if review drags on.
//
//   node scripts/seed-review-account.mjs         # dry run: prints the plan, contacts nothing
//   node scripts/seed-review-account.mjs --yes
//
// Accounts must exist already. This script creates none. Name them in the environment,
// or in a file kept outside the repository and passed with `node --env-file=FILE`:
//   REVIEW_EMAIL    the account reviewers sign in to
//   PARTNER_EMAIL   its opponent
//   DELETE_EMAIL    the account reviewers delete
// Passwords come from REVIEW_PASSWORD, PARTNER_PASSWORD, and DELETE_PASSWORD, or else
// from AWS SSM parameters named by REVIEW_SSM, where {n} stands for 1, 2, and 3 in that
// order. SSM is read in AWS_REGION (default us-east-2). Without either, or without the
// aws CLI, they are asked for on the terminal.
//
// With --yes it signs in to all three through the normal sign-in page, then:
//   1. refuses moderator, maker, or hidden accounts, accepts the terms, and sets names;
//   2. stops unless matches in widgets (the flag zolvery-widget-matches) are on for the
//      review account;
//   3. clears any block between the review account and the opponent;
//   4. finishes today's ranked Yacht Dice daily as the opponent, which also
//      puts it on the all-time "Best score" board;
//   5. leaves casual turn-based Reversi and Four in a Row tables between them, each
//      waiting on the review account after one move by the opponent. Four in a Row
//      moves last, so the Latest game widget opens on it. Other tables between the
//      two are closed. Both tables are replaced once either is played on, is older
//      than --max-age-hours (default 24), or was stranded by an update to its game;
//   6. checks that the Latest game widget shows Four in a Row, ready to play.
// The deletion-test account gets only step 1. The output also says whether iPhone push is on.
// Every session is signed out at the end. The review account's own daily stays unplayed.
//
// Options
//   --origin URL          default https://zolvery.com
//   --no-widget           skip the widget and leave one Mancala table instead
//   --review-name NAME    default "Robin Vale" (used only while the account has no name)
//   --partner-name NAME   default "Sam Alder"
//   --delete-name NAME    default "Alex Birch"
//   --max-age-hours N     replace a waiting table older than this
//   --skip-delete         leave the deletion-test account alone
//   --manual              open a visible Chrome window and let a person sign in
//   --dev                 use a local server's development sign-in (emails like a@example.test)
//
// Needs Node 22+ and Chrome or Chromium (CHROME picks one), and no packages.
// Nothing secret is printed or stored.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({
  options: {
    yes: { type: 'boolean', default: false },
    dev: { type: 'boolean', default: false },
    manual: { type: 'boolean', default: false },
    'no-widget': { type: 'boolean', default: false },
    origin: { type: 'string', default: 'https://zolvery.com' },
    'review-name': { type: 'string', default: 'Robin Vale' },
    'partner-name': { type: 'string', default: 'Sam Alder' },
    'max-age-hours': { type: 'string', default: '24' },
    'delete-name': { type: 'string', default: 'Alex Birch' },
    'skip-delete': { type: 'boolean', default: false },
  },
});
const env = process.env;
const ORIGIN = new URL(o.origin).origin;
const MAX_AGE = Number(o['max-age-hours']) * 3600_000;
const DAILY = 'yacht-dice';
const WIDGET = !o['no-widget'];
/** Tables the widget can play, each with the host's opening move. The last is moved last. */
const WIDGET_TABLES = [
  { game: 'reversi', opening: ['place', 19] },
  { game: 'four-in-a-row', opening: ['drop', 3] },
];
const PLAIN_TABLE = 'mancala';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const die = (m) => {
  console.error(`Error: ${m}`);
  process.exit(1);
};
const ct = (t) =>
  `${new Date(t).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' })} CT`;

const LIVE = ORIGIN === 'https://zolvery.com';
// Only ever type a password into Cognito's own page or Zolvery's custom Cognito domain.
const signInHost = (u) =>
  u.protocol === 'https:' &&
  (u.hostname.endsWith('.amazoncognito.com') || (LIVE && u.origin === 'https://auth.zolvery.com'));
const REGION = env.AWS_REGION || env.AWS_DEFAULT_REGION || 'us-east-2';
const SSM = env.REVIEW_SSM?.trim();
if (SSM && !SSM.includes('{n}')) die('REVIEW_SSM needs {n} where the account number goes');
const people = [
  { key: 'REVIEW', role: 'review account', name: o['review-name'] },
  { key: 'PARTNER', role: 'opponent account', name: o['partner-name'] },
  ...(o['skip-delete']
    ? []
    : [{ key: 'DELETE', role: 'deletion-test account', name: o['delete-name'] }]),
];
people.forEach((p, i) => {
  p.email = env[`${p.key}_EMAIL`]?.trim();
  p.password = env[`${p.key}_PASSWORD`];
  if (!p.email) die(`set ${p.key}_EMAIL`);
  if (SSM) p.param = SSM.replaceAll('{n}', String(i + 1));
});
if (new Set(people.map((p) => p.email.toLowerCase())).size < people.length)
  die('use different accounts');
if (!(MAX_AGE >= 0)) die('--max-age-hours must be a number');
if (o.dev && !/^http:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(ORIGIN))
  die('--dev is for a local server');

if (!o.yes) {
  console.log(`Dry run for ${ORIGIN}. Add --yes to apply.`);
  for (const p of people) {
    const from = p.password ? `${p.key}_PASSWORD` : p.param ? `SSM ${p.param}` : 'a prompt';
    console.log(
      `Would sign in to the ${p.role} ${p.email}${o.dev || o.manual ? '' : ` (password from ${from})`}, accept the terms, and name it "${p.name}" if unnamed.`,
    );
  }
  console.log(`Would finish today's ${DAILY} daily as the opponent.`);
  console.log(
    WIDGET
      ? `Would leave ${WIDGET_TABLES.map((t) => t.game).join(' and ')} tables on the review account's turn, close other tables between the two, and check the Latest game widget.`
      : `Would leave a ${PLAIN_TABLE} table on the review account's turn.`,
  );
  process.exit(0);
}

function ask(prompt) {
  if (!process.stdin.isTTY) die(`${prompt} is missing. Set it in the environment.`);
  return new Promise((done) => {
    process.stderr.write(`${prompt}: `);
    let s = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const on = (b) => {
      for (const ch of b.toString()) {
        if (ch === '\u0003') process.exit(130);
        if (ch === '\r' || ch === '\n') {
          process.stdin.off('data', on);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stderr.write('\n');
          return done(s);
        }
        s = ch === '\u007f' ? s.slice(0, -1) : s + ch;
      }
    };
    process.stdin.on('data', on);
  });
}

function fromSsm(p) {
  try {
    const out = execFileSync(
      'aws',
      [
        'ssm',
        'get-parameter',
        '--region',
        REGION,
        '--name',
        p.param,
        '--with-decryption',
        '--output',
        'json',
        '--no-cli-pager',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' },
    );
    return JSON.parse(out).Parameter.Value;
  } catch (e) {
    if (e.code === 'ENOENT') return undefined;
    if (e instanceof SyntaxError) die(`Unreadable answer from SSM for ${p.param}`);
    die(
      `Couldn't read ${p.param} from SSM: ${String(e.stderr || e.message).trim()}\nSet ${p.key}_PASSWORD to skip SSM.`,
    );
  }
}
if (!o.dev && !o.manual) {
  for (const p of people) {
    p.password ||= (p.param && fromSsm(p)) || (await ask(`${p.key}_PASSWORD`));
    if (!p.password) die(`${p.key}_PASSWORD is empty`);
  }
}

// ---- HTTP ----
function client(jar = new Map()) {
  const keep = (res) => {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const v = pair.slice(i + 1);
      if (v) jar.set(pair.slice(0, i), v);
      else jar.delete(pair.slice(0, i));
    }
    return res;
  };
  const raw = async (path, init = {}) =>
    keep(
      await fetch(new URL(path, ORIGIN), {
        redirect: 'manual',
        signal: AbortSignal.timeout(30000),
        ...init,
        headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...init.headers },
      }),
    );
  const api = async (path, body, headers = {}) => {
    for (let i = 0; ; i++) {
      const res = await raw(
        `/api${path}`,
        body === undefined
          ? { headers }
          : {
              method: 'POST',
              headers: { 'content-type': 'application/json', ...headers },
              body: JSON.stringify(body),
            },
      );
      const data = await res.json().catch(() => null);
      if ((res.status === 429 || res.status === 503) && i < 5) {
        await sleep(2000 * (i + 1));
        continue;
      }
      if (!res.ok)
        throw Object.assign(
          new Error(
            `${body === undefined ? 'GET' : 'POST'} /api${path}: ${res.status} ${data?.error ?? ''}`,
          ),
          { status: res.status },
        );
      return data;
    }
  };
  /** Asks as a widget does. A browser session stands in for a widget key. */
  const widget = (path, body) => api(`/widgets${path}`, body, { 'x-zolvery-widget': '3' });
  return { raw, api, widget };
}

async function devSignIn(p) {
  const c = client();
  const res = await c.raw('/api/auth/signin');
  const state = new URL(res.headers.get('location'), ORIGIN).searchParams.get('state');
  await c.raw(`/api/auth/callback?${new URLSearchParams({ state, code: p.email.split('@')[0] })}`);
  return c;
}

async function browserSignIn(p) {
  const home = process.env.HOME ?? '';
  const bin = [
    process.env.CHROME,
    '/usr/bin/google-chrome',
    '/usr/local/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    `${home}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
  ].find((b) => b && existsSync(b));
  if (!bin) throw new Error('No Chrome found. Set CHROME.');
  const dir = mkdtempSync(join(tmpdir(), 'zolvery-seed-'));
  const proc = spawn(
    bin,
    [
      ...(o.manual ? [] : ['--headless=new', '--disable-gpu']),
      '--no-sandbox',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${dir}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  try {
    let port;
    for (let i = 0; i < 100 && !port; i++) {
      await sleep(150);
      const f = join(dir, 'DevToolsActivePort');
      if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0];
    }
    if (!port) throw new Error('Chrome did not start');
    const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(
      (t) => t.type === 'page',
    );
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok, no) => {
      ws.onopen = ok;
      ws.onerror = () => no(new Error('No DevTools connection'));
    });
    let id = 0;
    const waiting = new Map();
    ws.onmessage = (m) => {
      const r = JSON.parse(m.data);
      waiting.get(r.id)?.(r);
      waiting.delete(r.id);
    };
    const cdp = (method, params = {}) =>
      new Promise((ok, no) => {
        waiting.set(++id, (r) => (r.error ? no(new Error(r.error.message)) : ok(r.result)));
        ws.send(JSON.stringify({ id, method, params }));
      });
    const ev = async (expression) =>
      (await cdp('Runtime.evaluate', { expression, returnByValue: true }).catch(() => null))?.result
        ?.value;
    const session = async () => {
      const { cookies } = await cdp('Network.getCookies', { urls: [ORIGIN] });
      const s = cookies.find((c) => /(^|-)zolvery_session$/.test(c.name) && c.value);
      return s && client(new Map([[s.name, s.value]]));
    };
    const fill = async (selector, text) => {
      const found =
        await ev(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.offsetParent);
        if (!e) return false; e.focus(); e.select(); return true; })()`);
      if (found) await cdp('Input.insertText', { text });
      return found;
    };
    const submit = () =>
      ev(`(() => { const f = [...document.querySelectorAll('input[name=username],input[type=email],input[type=password]')].find((e) => e.offsetParent)?.form ?? document;
        [...f.querySelectorAll('button[type=submit],input[type=submit]')].find((e) => e.offsetParent)?.click(); })()`);
    const USER = 'input[name=username],input[type=email]';
    const PASS = 'input[type=password]';

    // With ZolveryApp/ and no handoff token, the server picks the email-only Cognito
    // client even after Apple and Google sign-in are on.
    const ua = await ev('navigator.userAgent');
    await cdp('Emulation.setUserAgentOverride', { userAgent: `${ua} ZolveryApp/2` });
    await cdp('Page.navigate', { url: `${ORIGIN}/api/auth/signin` });
    if (o.manual) console.log(`Sign in as ${p.email} in the Chrome window.`);
    let step = o.manual ? 2 : 0;
    const until = Date.now() + (o.manual ? 300_000 : 45_000);
    while (Date.now() < until) {
      await sleep(500);
      const c = await session();
      if (c) return c;
      const href = await ev('location.href');
      if (!href?.startsWith('http')) continue;
      const u = new URL(href);
      if (u.origin === ORIGIN) {
        if (u.pathname === '/signin' && !o.manual)
          throw new Error(`Sign-in failed for ${p.email} (${u.search})`);
        continue;
      }
      if (step < 2 && !signInHost(u))
        throw new Error(`Unexpected sign-in host ${u.host}. Use --manual.`);
      if (step === 0 && (await fill(USER, p.email))) {
        await sleep(300);
        if (await fill(PASS, p.password)) step = 2;
        else step = 1;
        await submit();
      } else if (step === 1 && (await fill(PASS, p.password))) {
        step = 2;
        await submit();
      } else if (
        step === 2 &&
        !o.manual &&
        /incorrect username or password|user does not exist/i.test(
          (await ev('document.body.innerText')) ?? '',
        )
      ) {
        throw new Error(
          `Cognito refused ${p.email}. Check the password and that the account exists.`,
        );
      }
    }
    const said = await ev(
      `[...document.querySelectorAll('[role=alert],[class*=error]')].map((e) => e.innerText).join(' ').trim()`,
    );
    throw new Error(
      `Sign-in for ${p.email} did not finish${said ? `: ${said}` : ''}. Check the password and that the account exists, or try --manual.`,
    );
  } finally {
    proc.kill();
    await sleep(300);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

// ---- Games ----
async function move(c, m, mv) {
  const r = await c.api(`/matches/${m.id}/moves`, { move: mv, seq: m.observation.seq });
  if (!r.ok) throw new Error(`${m.game} refused ${JSON.stringify(mv)}: ${r.reason}`);
  return r.match;
}

const BOXES = [
  'ones',
  'twos',
  'threes',
  'fours',
  'fives',
  'sixes',
  'pair',
  'twoPairs',
  'threeKind',
  'fourKind',
  'smallStraight',
  'largeStraight',
  'fullHouse',
  'chance',
  'fiveKind',
];
function yachtMove({ dice, rolls, sheets }) {
  if (!rolls) return ['roll', []];
  const n = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dice) n[d]++;
  const faces = [6, 5, 4, 3, 2, 1];
  const sum = dice.reduce((a, b) => a + b, 0);
  const [a = 0, b = 0] = faces.filter((f) => n[f] >= 2);
  const three = faces.find((f) => n[f] >= 3) ?? 0;
  const four = faces.find((f) => n[f] >= 4) ?? 0;
  const run = [1, 2, 3, 4, 5, 6].filter((f) => n[f] === 1).length === 5;
  const pts = [1, 2, 3, 4, 5, 6]
    .map((f) => f * n[f])
    .concat([
      a * 2,
      b ? (a + b) * 2 : 0,
      three * 3,
      four * 4,
      run && !n[6] ? 15 : 0,
      run && !n[1] ? 20 : 0,
      three && b ? sum : 0,
      sum,
      n.includes(5) ? 50 : 0,
    ]);
  const open = BOXES.map((_, i) => i).filter((i) => sheets[0][i] === null);
  const best = open.reduce((x, y) => (pts[y] > pts[x] ? y : x));
  if (rolls < 3 && pts[best] < 15) {
    const top = faces.reduce((x, y) => (n[y] > n[x] ? y : x));
    return ['roll', dice.flatMap((d, i) => (d === top ? [i] : []))];
  }
  return ['score', BOXES[best]];
}

/** A pit whose last stone doesn't land in the store, so the turn passes. */
function mancalaMove({ ring }, seat) {
  const pits = [0, 1, 2, 3, 4, 5].map((i) => seat * 7 + i).filter((i) => ring[i] > 0);
  return [
    'sow',
    pits.find((i) => i + ring[i] !== seat * 7 + 6 && i + ring[i] !== seat * 7 + 19) ?? pits[0],
  ];
}

async function prepare(p) {
  p.c = await (o.dev ? devSignIn(p) : browserSignIn(p));
  const { actor } = await p.c.api('/session');
  if (!actor.id || actor.guest) throw new Error(`Not signed in as ${p.email}`);
  let acct = await p.c.api('/account');
  if (acct.email.toLowerCase() !== p.email.toLowerCase())
    throw new Error(`Signed in as ${acct.email}, expected ${p.email}`);
  if (acct.moderator || acct.maker)
    throw new Error(`${p.email} is a moderator or maker. Use a plain account.`);
  if (acct.hidden)
    throw new Error(`${p.email} is hidden by a moderator. Restore it at ${ORIGIN}/moderation.`);
  if (actor.terms) await p.c.api('/account/terms', { version: actor.terms.version });
  if (!acct.named) {
    await p.c.api('/account/name', { name: p.name });
    acct = await p.c.api('/account');
  }
  p.id = acct.id;
  p.name = acct.name;
  console.log(`Signed in to the ${p.role} as ${p.name}`);
}

async function seedDaily(p) {
  const today = await p.c.api(`/games/${DAILY}/today`);
  if (today.match?.status === 'finished')
    console.log(`${p.name} already finished today's ${DAILY}.`);
  else {
    let m = await p.c.api('/matches', { game: DAILY, daily: true });
    for (let i = 0; m.status === 'open' && i < 100; i++)
      m = await move(p.c, m, yachtMove(m.observation.state));
    if (m.status !== 'finished') throw new Error(`${DAILY} did not finish`);
    console.log(`${p.name} finished today's ${DAILY}: ${m.observation.result?.label ?? 'done'}.`);
  }
  const board = await p.c.api(`/games/${DAILY}/boards/today`);
  if (!board.me) throw new Error(`${p.name} is not on today's ${DAILY} leaderboard`);
  const best = await p.c.api(`/games/${DAILY}/boards/best`);
  if (!best.me) throw new Error(`${p.name} is not on the all-time ${DAILY} leaderboard`);
  console.log(
    `  Rank ${board.me.rank} of ${board.total} today, until ${ct(today.endsAt)}. Rank ${best.me.rank} of ${best.total} all time.`,
  );
}

// ---- Tables ----
const playerAt = (m, seat) => m.seats[seat]?.player;
const fresh = (b) => b.status === 'playing' && !!b.match && Date.now() - b.match.at <= MAX_AGE;
const waitsOn = (b, review, partner) =>
  b.status === 'playing' &&
  !!b.match &&
  b.match.turn.length > 0 &&
  playerAt(b.match, b.match.turn[0]) === review.id &&
  b.match.mover !== null &&
  playerAt(b.match, b.match.mover) === partner.id;

/** Whether a table is fresh and its match can still be played. */
async function reusable(b, p) {
  if (!fresh(b)) return false;
  try {
    await p.c.api(`/matches/${b.match.id}`);
    return true;
  } catch (e) {
    // A match stays open after an update to its game's rules, but answers 410.
    if (e.status === 410) return false;
    throw e;
  }
}

/** Briefs of the review account's tables that the opponent sits at too. */
async function shared(review, partner, more = []) {
  const ids = new Set([...(await review.c.api('/tables')).map((t) => t.id), ...more]);
  const out = [];
  for (const id of ids) {
    const b = await review.c.api(`/tables/${id}/brief`);
    if (b.players.some((x) => x.id === partner.id)) out.push(b);
  }
  return out;
}

async function close(b, review, partner) {
  if (b.status === 'playing' && b.match)
    try {
      await review.c.api(`/tables/${b.id}/forfeit`, { match: b.match.id });
    } catch (e) {
      // Looking at a table ends a match stranded by an update to its game.
      if (e.status === 410) await review.c.api(`/tables/${b.id}`);
      // The match may have ended since the brief was read.
      else if (
        e.status !== 409 ||
        (await review.c.api(`/tables/${b.id}/brief`)).status === 'playing'
      )
        throw e;
    }
  await review.c.api(`/tables/${b.id}/leave`, {});
  await partner.c.api(`/tables/${b.id}/leave`, {}).catch(() => {});
  console.log(`Closed an old ${b.game} table.`);
}

/** Opens a casual turn-based table hosted by the opponent, who moves first. */
async function open(game, review, partner) {
  const { id } = await partner.c.api('/tables', {
    game,
    pace: 'unhurried',
    casual: true,
    direct: false,
    players: 2,
  });
  const t = await review.c.api(`/tables/${id}/join`, {});
  if (t.status !== 'playing') await partner.c.api(`/tables/${id}/start`, {});
  return id;
}

async function report(id, review) {
  const b = await review.c.api(`/tables/${id}/brief`);
  const mine = (await review.c.api('/tables')).find((t) => t.id === id);
  if (!mine?.myTurn) throw new Error(`The ${b.game} table is not waiting on ${review.name}`);
  console.log(`${b.game} table waiting on ${review.name}: ${ORIGIN}/table/${id}`);
  console.log(
    `  Last move ${ct(b.match.at)}. It closes after 7 idle days, around ${ct(b.match.at + 7 * 86400_000)}.`,
  );
  return b;
}

async function seedPlain(review, partner) {
  const by = (seat, b) => (playerAt(b.match, seat) === review.id ? review : partner);
  let id = null;
  for (const b of await shared(review, partner)) {
    if (b.game !== PLAIN_TABLE || b.pace !== 'unhurried') continue;
    if (!id && (await reusable(b, review))) id = b.id;
    else await close(b, review, partner);
  }
  id ??= await open(PLAIN_TABLE, review, partner);
  let b = await review.c.api(`/tables/${id}/brief`);
  // At least one move by the partner, then stop on the review account's turn.
  for (let i = 0; i < 12; i++) {
    if (b.status !== 'playing') throw new Error(`The ${PLAIN_TABLE} table is ${b.status}`);
    if (waitsOn(b, review, partner)) break;
    const seat = b.match.turn[0];
    const c = by(seat, b).c;
    const m = await c.api(`/matches/${b.match.id}`);
    await move(c, m, mancalaMove(m.observation.state, seat));
    b = await review.c.api(`/tables/${id}/brief`);
  }
  await report(id, review);
}

/** The Latest game widget as this player sees it, or null while matches in widgets are off for them. */
async function latest(p, body = {}) {
  try {
    const s = await p.c.widget('/_latest', body);
    return s.card?.icon === 'signin' ? null : s;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

async function requireWidget(review, partner) {
  if (!(await latest(review)))
    throw new Error(
      `Matches in widgets are off for ${review.name}. Turn on zolvery-widget-matches for this account at ${ORIGIN}/moderation/settings, wait a minute, and rerun. Use --no-widget to seed without the widget.`,
    );
  if (!(await latest(partner)))
    console.log(`Warning: matches in widgets are off for ${partner.name}.`);
}

const tableIn = (s) => /^\/table\/([^/?]+)/.exec(s.game?.path ?? '')?.[1];
const spots = (s) => s.stage?.spots ?? [];
const playable = (s) =>
  !s.card &&
  !s.over &&
  !s.opens &&
  (s.taps?.length > 0 || spots(s).some((x) => x.cell !== undefined));

/** Whether these tables are exactly what a fresh run leaves. */
async function untouched(found, review, partner) {
  const kept = [];
  for (const { game } of WIDGET_TABLES) {
    const b = found.find((x) => x.game === game);
    if (!b?.match || b.pace !== 'unhurried' || b.host.id !== partner.id || b.players.length !== 2)
      return null;
    if (b.match.seq !== 1 || !waitsOn(b, review, partner)) return null;
    if (kept.length && b.match.at <= kept.at(-1).match.at) return null;
    // Before reading the table, which would end a stranded match.
    if (!(await reusable(b, review))) return null;
    const t = await review.c.api(`/tables/${b.id}`);
    if (!t.casual || t.ranked) return null;
    kept.push(b);
  }
  return kept;
}

async function seedWidget(review, partner) {
  // Finished matches stay in the widget for a while, though /tables leaves them out.
  const listed = (await review.c.widget('')).games.flatMap(
    (g) => /^_table_(.+)$/.exec(g.slug)?.[1] ?? [],
  );
  const found = await shared(review, partner, listed);
  const kept = (await untouched(found, review, partner)) ?? [];
  for (const b of found) if (!kept.includes(b)) await close(b, review, partner);

  const ids = kept.map((b) => b.id);
  if (!ids.length) {
    for (const { game, opening } of WIDGET_TABLES) {
      const id = await open(game, review, partner);
      const { match } = await review.c.api(`/tables/${id}/brief`);
      if (!match || playerAt(match, match.turn[0]) !== partner.id)
        throw new Error(`${partner.name} doesn't move first in ${game}`);
      // The widget shows the newest move, so each needs a later time.
      await sleep(20);
      await move(partner.c, await partner.c.api(`/matches/${match.id}`), opening);
      ids.push(id);
    }
  }
  for (const id of ids) await report(id, review);

  const top = ids.at(-1);
  const { game } = WIDGET_TABLES.at(-1);
  const s = await latest(review);
  if (!s) throw new Error(`Matches in widgets went off for ${review.name}`);
  const shown = s.card?.title ?? s.game?.name;
  if (tableIn(s) !== top)
    throw new Error(
      `The Latest game widget shows ${shown} (${s.game?.path}) instead of the ${game} table. Finish that match first.`,
    );
  if (!playable(s)) throw new Error(`The ${game} table can't be played in the widget: ${s.status}`);
  if (s.action?.id !== 'next')
    throw new Error('The Latest game widget has no button for the next game');
  const next = await latest(review, { token: s.token, action: 'next' });
  if (!next || tableIn(next) !== ids.at(-2) || !playable(next))
    throw new Error(
      `The widget's next game is ${next?.game?.name} (${next?.game?.path}), which isn't the other seeded table ready to play`,
    );
  console.log(
    `The Latest game widget shows ${s.game.name}, ready to play, with ${next.game.name} next.`,
  );
}

const [review, partner] = people;
let failed = false;
try {
  await prepare(review);
  await prepare(partner);
  if (WIDGET) await requireWidget(review, partner);
  for (const [a, b] of [
    [review, partner],
    [partner, review],
  ])
    if ((await a.c.api('/blocks')).some((x) => x.id === b.id)) {
      await a.c.api(`/blocks/${b.id}`, { blocked: false });
      console.log(`${a.name} unblocked ${b.name}.`);
    }
  await seedDaily(partner);
  await (WIDGET ? seedWidget : seedPlain)(review, partner);
  // Last, so a problem here doesn't hold up the main setup.
  if (people[2]) await prepare(people[2]);
  // Only a signed-in caller can see whether iPhone push is on.
  const push = await review.c.api('/notifications').catch(() => null);
  console.log(
    push?.transports?.includes('apns')
      ? 'iPhone push (APNs) is on.'
      : 'Warning: iPhone push (APNs) is off on this server.',
  );
  console.log('Ready.');
} catch (e) {
  failed = true;
  console.error(`Error: ${e.message}`);
} finally {
  for (const p of people) await p.c?.api('/auth/signout', {}).catch(() => {});
}
process.exit(failed ? 1 : 0);
