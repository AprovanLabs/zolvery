// Gameplay takes and stills for the launch campaign. Themed videos reuse some of them.
import { readFileSync } from 'node:fs';
import { decodeDrawing } from 'zolvery';
import { open, sleep, ease, drag, span, slide, sim, makes, REPO, type Capture } from 'kit';
import * as K from 'repo/games/klondike-solitaire/rules';
import * as C from 'repo/games/cabbage-watch/garden';
import { best } from 'repo/games/crowflight/trip';
import { bank } from 'repo/games/above-your-eyes/session';
import * as U from 'repo/games/royal-game-of-ur/track';
import * as A from 'repo/games/afterletter/words';

export const takes: Record<string, Capture> = {};

async function sport(name: string, slug: string, o: any) {
  const c = await open(slug, { w: 480, h: 860, dpr: 2, autopilot: 'hard', level: 'easy', ...o });
  const found = await c.ev(() => (window as any).cap.found);
  await c.freeze();
  await c.click(c.btn('Start'), { mark: false });
  await c.until(() => c.loc('.z-arena[data-live]').count());
  await c.fit('.z-arena-svg', 6);
  await c.start(name);
  await c.rec(found.lead);
  c.mark('score');
  await c.still(name);
  await c.rec(o.tail ?? 1.2);
  await c.stop();
  await c.close();
}
takes.hockey = () => sport('hockey', 'hockey', { seed: 3, seek: { lead: 4.5, call: 'quick', min: 12 } });
takes.basketball = () => sport('basketball', 'basketball', { seed: 7, seek: { lead: 4.5, gain: 3, min: 10 } });
takes.basketball2 = () => sport('basketball2', 'basketball', { seed: 4, seek: { lead: 4.5, min: 15 } });

async function eye(name: string, seed: number, task: string, o: any = {}) {
  const s = sim('judge-by-eye');
  const m = await s.start({ seed });
  const at = m.state.rounds.findIndex((r: any) => r.task === task);
  const replay: any[] = [];
  for (let i = 0; i < at; i++) replay.push({ seat: 0, move: ['fit', [m.state.rounds[i].answer, 0]] }, { seat: 0, move: ['next'] });
  const r = m.state.rounds[at];
  const c = await open('judge-by-eye', { seed, replay, w: 440, h: 720, dpr: 2.2 });
  await c.freeze();
  await c.fit('.j-canvas', 6);
  const goal = r.answer + (o.off ?? 0);
  const from = o.from ?? r.start;
  await slide(c, from);
  await c.skip(400);
  await c.start(name);
  await c.rec(o.pre ?? 0.6);
  const over = goal + Math.round((r.max - r.min) * 0.08);
  const go = (a: number, b: number, t: number) => c.rec(t, (i, n) => slide(c, Math.round(a + (b - a) * ease((i + 1) / n))));
  c.cue('slideLong', 0.6);
  await go(from, over, o.t1 ?? 0.9);
  c.cue('slide', 0.4);
  await go(over, goal, 0.4);
  await c.rec(0.2);
  await c.still(name + '-pre');
  await c.rec(o.wait ?? 0.2);
  c.mark('fit');
  await c.click(c.loc('.z-controls button').last(), { dom: true, mark: false });
  c.cue('splash', 0.8); c.cue('plop', 0.7, 0, 0.25); c.cue('good', 0.9, 0, 0.45);
  await c.rec(o.post ?? 2);
  await c.still(name);
  await c.stop();
  await c.close();
}
takes.tank = makes(['tank', 'tank-pre'], () => eye('tank', 8, 'tank'));

async function cabbage(name: string, seed: number, o: any = {}) {
  const c = await open('cabbage-watch', { seed, w: 440, h: 640, dpr: 2.2 });
  const st = await c.state();
  const a = C.acts(st.solution);
  const cells = c.loc('[data-cell]');
  await c.freeze();
  await span(c, '.z-sheet-head', c.frame.getByRole('group', { name: 'Garden' }), 8);
  await c.region('board', c.frame.getByRole('group', { name: 'Garden' }));
  const act = async (k: number, rec: boolean) => {
    const [who, dest, goat] = a[k];
    const s = C.stand(st, a.slice(0, k));
    const wait = (t: number) => (rec ? c.rec(t) : c.skip(t * 1000));
    if (dest !== s.gardeners[who]) {
      await c.click(cells.nth(s.gardeners[who]), { mark: rec }); await wait(o.pace ?? 0.35); await c.click(cells.nth(dest), { mark: rec });
      await wait(o.gap ?? 0.4);
    }
    if (goat >= 0) {
      const g = s.goats[goat];
      if (dest === s.gardeners[who]) { await c.click(cells.nth(dest), { mark: rec }); await wait(0.2); }
      await c.click(cells.nth(g), { mark: rec });
      await wait(o.gap ?? 0.4);
    }
    await c.key('Escape');
  };
  const pre = o.pre ?? 0;
  for (let k = 0; k < pre; k++) await act(k, false);
  await c.skip(800);
  await c.still(name);
  await c.start(name);
  await c.rec(o.hold ?? 0.6);
  c.mark('go1');
  for (let k = pre; k < a.length; k++) await act(k, true);
  await c.rec(0.3);
  c.mark('charge');
  await c.key('g');
  await c.rec(3);
  await c.stop();
  await c.close();
}
takes.cabbage = () => cabbage('cabbage', 24, { pre: 1, pace: 0.3, gap: 0.4, hold: 0.5 });
takes.cabbagelong = () => cabbage('cabbagelong', 80, { hold: 2.0, pace: 0.5, gap: 0.6 });

export async function sol(name: string, seed: number, o: any) {
  const s = sim('klondike-solitaire');
  const settings = { level: 'easy' };
  const r = await s.play(await s.start({ seed, settings }), (m) => K.ready(m.state));
  const from = o.from < 0 ? r.log.length + o.from : o.from;
  const c = await open('klondike-solitaire', { seed, settings, replay: r.log.slice(0, from), w: 480, h: 720, dpr: 2.1, auto: false });
  await c.freeze();
  const B = await c.box('.kl-table');
  const card = (p: number, n = 1) => c.loc(`[data-pile="${p}"] .z-card`).nth(-n);
  const bottom = await c.fev(() => Math.max(...[...document.querySelectorAll('.z-card')].map((e) => e.getBoundingClientRect().bottom)));
  c.setClip({ x: B.x, y: B.y, width: B.width, height: Math.min(B.height, bottom - B.y + (o.extra ?? 60)) });
  await c.still(name);
  if (o.only) return c.close();
  await c.start(name);
  await c.rec(0.4);
  const moves = r.log.slice(from, from + (o.n ?? 99));
  let dragged = 0;
  for (const { move } of moves) {
    if (move[0] === 'draw') { await c.click(c.loc('[data-pile="12"]')); await c.rec(0.3); continue; }
    const [f, to, n] = move[1];
    const b = await c.box(card(f, n));
    const p = { x: b.x + b.width / 2, y: b.y + Math.min(b.height / 2, n > 1 ? 10 : 99) };
    if (n > 1 && to < 7 && dragged < (o.drags ?? 2)) {
      dragged++;
      const d = await c.mid(card(to));
      await drag(c, [p, { x: d.x, y: d.y - b.height / 2 + 10 + 20 }], 0.55);
      const st = await c.state();
      if (st.moves === (await s.move(r.hist[from + moves.findIndex((x: any) => x.move === move)], move)).state.moves - 1) await c.move(move);
      await c.rec(0.3);
    } else {
      c.tap(p.x, p.y);
      await c.move(move);
      await c.rec(o.gap ?? 0.42);
    }
  }
  await c.rec(1.2);
  await c.stop();
  await c.close();
}
takes.sol = () => sol('sol', 12, { from: -2, extra: 30, only: true });
takes.sollong = () => sol('sollong', 2, { from: 62, n: 16, gap: 0.5, drags: 3 });

export async function party(name: string, words: string[], marks: string, gap = 0.9, o: any = {}) {
  const ids = words.map((w) => { const i = bank().cards.indexOf(w); if (i < 0) throw new Error(w); return i; });
  const c = await open('above-your-eyes', { w: 440, h: 560, dpr: 2.2, tilt: 'ready', after: { deal: { stack: [...ids, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] } }, ...o });
  await c.click(c.btn(/^Mix of everything/), { mark: false });
  await sleep(400);
  await c.freeze();
  await c.click(c.btn('Start round'), { mark: false });
  await c.skip(3300, 100);
  await c.fit('.a-stage', 6);
  await c.still(name);
  await c.start(name);
  for (const m of marks) {
    await c.rec(gap);
    await c.click(m === '1' ? '.a-yes' : '.a-pass');
    await c.recUntil(() => c.loc('.a-card[data-tone="card"]').count(), 2);
  }
  await c.rec(0.8);
  await c.stop();
  await c.close();
}
takes.party = () => party('party', ['Flamingo', 'Roller coaster', 'Spaghetti', 'Volcano'], '111', 0.8);

/** Replays a match up to move `at`, then plays `n` of seat 0's moves on camera. */
async function shots(name: string, slug: string, o: any, at: number | ((r: any) => number), n = 1, max = 5) {
  const s = sim(slug);
  const r = await s.play(await s.start(o), undefined, 60);
  const i = typeof at === 'number' ? at : at(r);
  const c = await open(slug, { w: 480, h: 860, dpr: 2, ...o, replay: r.log.slice(0, i), botDelay: 60000 });
  await c.freeze();
  const board = c.frame.getByRole('application').first();
  await c.fit(board, 6);
  await c.still(name);
  await c.start(name);
  await c.rec(0.5);
  for (let k = 0; k < n; k++) {
    c.mark('shot' + k);
    await c.move(r.log[i + k].move);
    await c.rec(0.3);
    await c.recUntil(async () => !(await c.loc('[data-rolling="true"]').count()), max);
    c.mark('rest' + k);
    await c.rec(0.6);
  }
  await c.rec(0.6);
  await c.stop();
  await c.close();
}
takes.crok = () => shots('crok', 'crokinole', { seed: 5, level: 'easy' }, 21);
takes.pool = () => shots('pool', 'pool', { seed: 4, level: 'easy' }, 0, 1, 3.5);
takes.golf = () => shots('golf', 'mini-golf', { seed: 6, count: 1 }, (r) => r.hist.findIndex((m: any) => m.state.at === 3), 1, 5);

takes.branch = async () => {
  const s = sim('branch-line');
  const o: any = { count: 4, settings: { talk: 'aloud', record: true }, level: 'hard' };
  let r: any;
  for (let seed = 1; seed < 60; seed++) {
    const m = await s.start({ ...o, seed });
    if (m.state.roles[0] !== 'rival') continue;
    r = await s.play(m);
    if (r.match.state.winner === 'rival') { o.seed = seed; break; }
  }
  const from = r.log.findIndex((l: any, i: number) => l.seat === 0 && r.hist[i].state.plays.length >= 4);
  const c = await open('branch-line', { ...o, replay: r.log.slice(0, from), w: 440, h: 900, dpr: 2.1, botDelay: 600 });
  await c.freeze();
  await span(c, '.z-board', '.bl-map', 6);
  await c.region('board', '.bl-map');
  await c.still('branch');
  await c.start('branch');
  await c.rec(0.5);
  for (let k = 0; k < 200 && (await c.state()).left > 1; k++) {
    if (!(await c.myTurn()) && (await c.state()).left <= 1) break;
    if (await c.myTurn()) {
      const mv = await c.ev(() => (window as any).cap.suggest());
      const p = await c.mid(c.loc('.bl-map [data-cell]').nth(mv[1]));
      c.tap(p.x, p.y);
      await c.move(mv);
    }
    await c.rec(0.4);
  }
  c.mark('end');
  await c.rec(1);
  await c.stop();
  await c.close();
};

const day = (n: string) => JSON.parse(readFileSync(`${REPO}/games/twine-and-tacks/data/days/${n}.json`, 'utf8'));
async function twine(name: string, n: string, ex = 0, sec = 3) {
  const d = day(n);
  const c = await open('twine-and-tacks', { content: d, daily: true, w: 440, h: 700, dpr: 2.2 });
  const pad = c.frame.getByRole('application', { name: /Drawing board/ });
  const b = await c.box(pad);
  await c.freeze();
  await span(c, '.z-heading', pad, 10);
  await c.region('board', pad);
  const p = decodeDrawing(d.examples[ex]).strokes[0].points;
  const pts: { x: number; y: number; l: number }[] = [];
  let L = 0;
  for (let i = 0; i < p.length; i += 2) { if (i) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); pts.push({ x: b.x + (p[i] / 320) * b.width, y: b.y + (p[i + 1] / 320) * b.height, l: L }); }
  await c.start(name);
  await c.rec(0.3);
  const m = c.page.mouse;
  await m.move(pts[0].x, pts[0].y); await m.down();
  let k = 1;
  await c.rec(sec, async (i, t) => {
    if (i % 12 === 0) c.cue('scribble', 0.5, (i % 5) - 2);
    const u = (i + 1) / t, e = (0.5 * u + 0.5 * ease(u)) * L;
    while (k < pts.length && pts[k].l <= e + 1e-6) { await m.move(pts[k].x, pts[k].y); k++; }
  });
  await m.up(); await m.move(1, 1);
  c.mark('done'); c.cue('good', 0.8);
  await c.rec(1);
  await c.still(name);
  await c.stop();
  await c.close();
}
takes.twine = () => twine('twine', '019', 0, 2.8);

async function football(name: string, seed: number) {
  const c = await open('american-football', { w: 480, h: 860, dpr: 2, seed, level: 'easy' });
  await c.freeze();
  await c.click(c.btn('Start'), { mark: false });
  await c.until(() => c.loc('.z-arena[data-live]').count());
  await c.skip(300);
  await c.key('Backspace');
  await c.skip(200);
  const f = await c.box('.z-arena-svg');
  await c.fit('.z-arena-svg', 4);
  const u = f.width / 36;
  const routes: [number, [number, number][]][] = [
    [2, [[0, 6], [1, 12], [8, 20]]],
    [3, [[0, 8], [-1, 14], [-1, 24]]],
    [4, [[0, 5], [3, 9], [10, 13]]],
  ];
  await c.start(name);
  await c.rec(0.3);
  for (const [i, mv] of routes) {
    const p = await c.mid(`[data-man="${i}"]`);
    c.cue('scribble', 0.6);
    await drag(c, [p, ...mv.map(([x, y]) => ({ x: p.x + x * u, y: p.y - y * u }))], 0.6);
    await c.rec(0.1);
  }
  await c.click('[data-man="0"]', { mark: false });
  await c.rec(0.3);
  await c.still(name);
  c.mark('snap');
  await c.click('.fb-go', { dom: true, mark: false });
  const ph = () => c.fev(() => { const e = document.querySelector('.fb-stage') as HTMLElement; return [e.dataset.phase, e.dataset.ball, document.querySelector('.z-arena-call')?.textContent ?? '']; });
  await c.recUntil(async () => (await ph())[0] === 'live', 4);
  c.mark('live');
  c.mark('throw');
  await c.recUntil(async () => (await ph())[1] !== '1' && (await ph())[1] !== '0' || (await ph())[0] !== 'live', 4);
  c.mark('catch');
  await c.recUntil(async () => (await ph())[0] !== 'live', 8);
  c.mark('end');
  await c.rec(0.3);
  await c.rec(1);
  await c.stop();
  await c.close();
}
takes.football = () => football('football', 24);

async function ur(name: string, seed: number, at: number, n: number, gap = 1.1) {
  const s = sim('royal-game-of-ur');
  const o = { seed, level: 'easy' };
  const r = await s.play(await s.start(o), undefined, at + n + 2);
  const c = await open('royal-game-of-ur', { ...o, replay: r.log.slice(0, at), w: 460, h: 600, dpr: 2.3, css: '.ur{row-gap:16px!important}', botDelay: gap * 1000, speed: 'normal' });
  await c.freeze();
  await c.skip(1500);
  const B = await c.box('.u-board'), S = await c.box('.ur > *'), D = await c.box('.z-dice-row');
  c.setClip({ x: B.x - 8, y: S.y - 8, width: B.width + 16, height: D.y + D.height + 18 - S.y });
  await c.region('board', '.u-board');
  await c.still(name);
  await c.start(name);
  await c.rec(0.7);
  for (let k = at; k < at + n; k++) {
    const L = r.hist[k + 1].state.last;
    const tag = (r.log[k].seat ? 'b' : 'a') + (L.captured ? 'X' : U.isRosette(L.to) ? 'R' : '.') + (k - at);
    if (r.log[k].seat === 0) {
      const roll = r.hist[k].state.dice.reduce((a: number, b: number) => a + b, 0);
      const to = r.log[k].move[1] + roll;
      const { along, lane } = to === 15 ? { along: 5, lane: 0 } : U.cellOf(to);
      const cell = c.loc('.u-board [data-cell]').nth((lane ? 1 : 2) * 8 + along);
      const p = await c.mid(cell);
      c.tap(p.x, p.y);
      c.mark(tag);
      await c.move(r.log[k].move);
      await c.rec(gap);
    } else {
      const want = JSON.stringify(r.hist[k + 1].state.sides);
      await c.recUntil(async () => JSON.stringify((await c.state()).sides) === want, 4);
      c.mark(tag);
      await c.rec(gap);
    }
  }
  await c.rec(0.6);
  await c.stop();
  await c.close();
}
takes.ur = () => ur('ur', 9, 73, 4, 1.1);
takes.urlong = () => ur('urlong', 15, 65, 6, 1.5);

async function after(name: string, i: number, words: string[], pre: number, pace = 0.14, hold = 0.6, post = 1.1) {
  const d = A.deal(i);
  let rack = d.start;
  const replay: any[] = [];
  for (const w of words.slice(0, pre)) { const t = A.tilesFor(rack, w)!; replay.push({ seat: 0, move: ['play', t] }); rack = A.advance(rack, t); }
  const c = await open('afterletter', { patch: { ...d, rack: d.start }, replay, w: 480, h: 720, dpr: 2.2, speed: 'normal', css: '.afterletter .z-status{visibility:hidden}' });
  await c.freeze();
  await c.skip(800);
  const H = await c.box('.a-head'), P = await c.box('.a-play');
  c.setClip({ x: 0, y: Math.max(0, H.y - 14), width: 480, height: P.y + P.height - H.y + 30 });
  await c.region('board', '.a-rack');
  await c.start(name);
  await c.rec(0.4);
  for (const [k, w] of words.slice(pre).entries()) {
    const t = A.tilesFor(rack, w)!;
    c.mark('w' + k);
    for (const j of t) { await c.click(c.frame.locator('.a-tile').nth(j), { mark: false, dom: true }); await c.rec(pace); }
    await c.rec(hold);
    if (k === 0) await c.still(name);
    c.mark('p' + k);
    await c.click('.a-play');
    c.cue('place', 0.9); c.cue('flip', 0.8, 0, 0.12); c.cue('flip', 0.6, 2, 0.24);
    await c.rec(post);
    rack = A.advance(rack, t);
  }
  await c.stop();
  await c.close();
}
takes.after = () => after('after', 248, ['horse', 'planet', 'music', 'pirate'], 1, 0.13, 0.6, 1.0);
takes.afterlong = () => after('afterlong', 248, ['horse', 'planet', 'music', 'pirate'], 0, 0.14, 0.7, 1.1);

/** Pass and play: play `at` moves ahead, then film `n` more. */
async function shared(name: string, slug: string, o: any = {}) {
  const s = sim(slug);
  const so = { seed: o.seed ?? 3, level: o.level ?? 'medium', count: o.count, shared: o.shared, names: o.names };
  const r = await s.play(await s.start(so), undefined, o.at ?? 20);
  const c = await open(slug, { ...so, replay: r.log, w: o.w ?? 440, h: o.h ?? 760, dpr: 2.2, botDelay: 60000, speed: 'normal', css: o.css });
  await c.freeze();
  await c.skip(1500);
  if (o.to) await span(c, '.z-board', o.to, 8); else await c.fit(o.fit ?? '.z-board', 6);
  await c.still(name);
  if (o.n) {
    await c.start(name);
    await c.rec(0.5);
    for (let k = 0; k < o.n; k++) {
      c.mark('m' + k);
      const res = await c.auto(o.strength ?? 'medium');
      if (!res?.r?.ok) console.error(name, JSON.stringify(res));
      await c.rec(o.gap ?? 1.2);
    }
    await c.rec(0.5);
    await c.stop();
  }
  await c.close();
}
takes.shared2 = () => shared('shared2', 'bagh-chal', { shared: true, names: ['Player 1', 'Player 2'], at: 24, n: 5, gap: 1.0 });

// Stills for posts and the gallery.

// A capture in the middle of a busy Ur board, caught mid-move.
takes['ur-hit'] = async () => {
  const s = sim('royal-game-of-ur');
  let found: any;
  for (let seed = 20; seed < 300 && !found; seed++) {
    const o = { seed, level: 'easy' };
    const r = await s.play(await s.start(o), undefined, 90);
    const i = r.log.findIndex((l: any, i: number) => {
      const L = r.hist[i + 1].state.last, b = r.hist[i].state;
      const on = (side: number[]) => side.slice(1, 15).reduce((a, x) => a + x, 0);
      return l.seat === 0 && L.captured && L.to - L.from >= 2 && L.from >= 5 && L.to >= 7 && L.to <= 11 && on(b.sides[0]) + on(b.sides[1]) >= 8 && b.sides[0][15] >= 1 && b.sides[1][15] >= 1;
    });
    if (i >= 0) found = { o, r, i };
  }
  const { o, r, i } = found;
  const c = await open('royal-game-of-ur', { ...o, replay: r.log.slice(0, i), w: 580, h: 640, dpr: 2.5, css: '.ur{row-gap:18px!important}', botDelay: 60000, speed: 'normal' });
  await c.freeze(); await c.skip(1500);
  await span(c, '.ur > *', '.z-dice-row', 14);
  await span(c, '.ur > *', '.u-board', 14);
  await c.move(r.log[i].move);
  await c.skip(320, 16);
  await c.skip(48, 12);
  await c.still('ur-hit');
  await c.close();
};

takes['crow-still'] = async () => {
  const s = sim('crowflight');
  // The fourth trip with well-spaced cities.
  let n = 0;
  for (let seed = 1; seed < 200; seed++) {
    const settings = { region: 'usa' };
    const t = (await s.start({ seed, settings })).state.trips[0];
    const w = best(t).stops, pts = [t.from, ...w.map((i) => t.offer[i]), t.to];
    const gap = Math.min(...pts.slice(1).map((p, i) => Math.hypot((p.lon - pts[i].lon) * 0.75, p.lat - pts[i].lat)));
    if (gap < 4.5 || Math.abs(t.from.lat - t.to.lat) < 5) continue;
    if (n++ < 3) continue;
    const c = await open('crowflight', { seed, settings, replay: w.map((i) => ({ seat: 0, move: ['fly', i] })), w: 520, h: 760, dpr: 2.2 });
    await span(c, '.z-heading', '.z-heading + *', 10);
    await c.still('crow-still');
    return c.close();
  }
};

takes['branch-still'] = async () => {
  const s = sim('branch-line');
  // The second long match where the first seat is the rival.
  let n = 0;
  for (let seed = 1; seed < 80; seed++) {
    const o = { seed, count: 4, settings: { talk: 'aloud', record: true }, level: 'hard' };
    const m = await s.start(o);
    if (m.state.roles[0] !== 'rival') continue;
    const r = await s.play(m);
    let i = -1;
    r.log.forEach((l: any, k: number) => { if (l.seat === 0 && r.hist[k].state.left >= 2) i = k; });
    if (i < 0 || r.hist[i].state.plays.length < 8) continue;
    if (n++ < 1) continue;
    const c = await open('branch-line', { ...o, replay: r.log.slice(0, i), w: 440, h: 900, dpr: 2.2, botDelay: 60000 });
    await c.freeze(); await c.skip(1500);
    await span(c, '.z-rolecard', '.bl-map', 10);
    await c.still('branch-still');
    return c.close();
  }
};

takes['four-still'] = async () => {
  const replay = [3, 3, 2, 4, 4, 2, 1, 5, 3, 2, 5, 1, 4, 6, 2, 3].map((m, i) => ({ seat: i % 2, move: ['drop', m] }));
  const c = await open('four-in-a-row', { replay, w: 440, h: 560, dpr: 2.2, botDelay: 60000 });
  await span(c, '.z-board > *', '.f-grid', 12);
  await c.still('four-still');
  await c.close();
};

takes['history'] = makes(['history-bagh-chal', 'history-surakarta', 'history-konane'], async () => {
  for (const [g, at] of [['bagh-chal', 30], ['surakarta', 30], ['konane', 14]] as any) {
    const s = sim(g), so = { seed: 3, level: 'easy' };
    const r = await s.play(await s.start(so), undefined, at);
    const c = await open(g, { ...so, replay: r.log, w: 440, h: 760, dpr: 2.2, botDelay: 60000 });
    await c.freeze(); await c.skip(1500);
    const idx = await c.fev(() => { const k = [...document.querySelector('.z-board')!.children].map((e) => e.getBoundingClientRect().height); return k.indexOf(Math.max(...k)); });
    await c.fit(c.loc('.z-board > *').nth(idx), 8);
    await c.still('history-' + g);
    await c.close();
  }
});
