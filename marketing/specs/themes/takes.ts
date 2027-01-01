// Gameplay takes for the themed trailers. Sports takes come from specs/launch/takes.ts.
import { promptBank } from 'zolvery';
import { open, ease, drag, sim, turns, type Cap, type Capture } from 'kit';
import { party, sol } from '../launch/takes';
import { bank as scales } from 'repo/games/where-it-lands/rules';
import { bank as links } from 'repo/games/link-a-few/links';
import drawText from 'repo/games/watch-me-draw/prompts.txt';

export const takes: Record<string, Capture> = {};
const PAD = '.z-board{padding:14px!important;box-sizing:border-box}';
const TIGHT = '.z-board{row-gap:14px!important;gap:14px!important;min-height:0!important;height:auto!important;justify-content:flex-start!important}';

const around = (c: Cap, sels: (string | any)[], pad = 12) => c.around(sels, pad, 0, true);
const quiet = async (c: Cap, l: any, wait = 500) => { await c.skip(wait, 100); await c.click(l, { mark: false }); await c.skip(wait, 100); };

const run = (name: string, slug: string, { tight = true, ...o }: any) => turns(name, slug, { clip: ['.z-cells'], full: true, gap: 0.8, ...o, css: PAD + (tight ? TIGHT : '') + (o.css ?? '') });
const card = (mv: any) => `.z-hand [data-card="${typeof mv[1] === 'string' ? mv[1] : mv[1]?.card}"]`;
const cell = (i: number) => `[data-cell="${i}"]`;

// ---------- Word games
takes.gems = async () => {
  const c = await open('gemcount', { seed: 13, w: 460, h: 640, dpr: 2.2, speed: 'normal', css: PAD + TIGHT + '.g-bar .z-button,.z-tools{display:none!important}' });
  const st = await c.state();
  await c.freeze(); await c.skip(800, 100);
  await around(c, ['.g-bar', '.g-found'], 12);
  await c.region('board', '.z-cells');
  await c.start('gems');
  await c.rec(0.4);
  for (const [k, p] of st.solution.slice(0, 2).entries()) {
    const pts = []; for (const i of p) pts.push(await c.mid(cell(i)));
    c.mark('w' + k);
    await drag(c, pts, 0.2 * p.length, { hold: 0.1, release: false });
    c.mark('h' + k);
    await c.rec(0.5);
    await c.page.mouse.up(); await c.page.mouse.move(1, 1); await c.settle();
    c.mark('d' + k);
    await c.rec(0.8);
  }
  await c.stop(); await c.close();
};

takes.search = async () => {
  const s = sim('word-search'), o = { seed: 6, settings: { level: 'easy' } };
  const st = (await s.start(o)).state;
  const order = st.spans.map((_: any, i: number) => i).sort((a: number, b: number) => st.words[b].length - st.words[a].length);
  const replay = order.slice(0, 2).map((i: number) => ({ seat: 0, move: ['find', [st.spans[i]]] }));
  const c = await open('word-search', { ...o, replay, w: 460, h: 700, dpr: 2.2, speed: 'normal', css: PAD + TIGHT });
  await c.freeze(); await c.skip(800, 100);
  await around(c, ['.w-board', '.w-words'], 12);
  await c.region('board', '.w-board');
  await c.start('search');
  await c.rec(0.4);
  for (const [k, i] of order.slice(2, 5).entries()) {
    c.mark('w' + k);
    c.cue('slide', 0.5);
    await drag(c, [await c.mid(cell(st.spans[i][0])), await c.mid(cell(st.spans[i][1]))], 0.7, { hold: 0.1 });
    await c.rec(0.45);
  }
  await c.rec(0.4);
  await c.stop(); await c.close();
};

takes.cross = async () => {
  const c = await open('crossword', { seed: 9, w: 420, h: 900, dpr: 2.4, speed: 'normal', css: PAD });
  const sol: string = (await c.state()).solution;
  const letters = [...sol].filter((x) => x !== '#');
  await c.freeze();
  for (const x of letters.slice(0, 8)) { await c.key(x); await c.skip(60, 30); }
  await c.skip(600, 100);
  await around(c, ['.z-cells', '.z-keys'], 12);
  await c.region('board', '.z-cells');
  await c.start('cross');
  await c.rec(0.4);
  for (const [k, x] of letters.slice(8, 19).entries()) {
    const p = await c.mid(`.z-key[aria-label="${x.toUpperCase()}"]`);
    c.tap(p.x, p.y); c.cue('tap', 0.6, (k % 3) - 1);
    await c.key(x);
    await c.rec(k === 1 || k === 6 ? 0.5 : 0.24);
  }
  await c.rec(0.6);
  await c.stop(); await c.close();
};

takes.table = async () => {
  const c = await open('table-for-three', { seed: 13, settings: { level: 'easy' }, w: 440, h: 600, dpr: 2.3, speed: 'normal', css: PAD + TIGHT + '.z-tools{opacity:0}' });
  const st = await c.state();
  const g = (w: string) => c.loc('.s-guest').filter({ hasText: new RegExp(`^${w}$`, 'i') }).first();
  const all: string[] = st.tables.flatMap((t: any) => t.guests);
  await c.freeze();
  for (const w of all.slice(0, 4)) { await c.click(g(w), { mark: false }); await c.skip(300, 100); }
  await c.skip(600, 100);
  { const A = await c.box('.s-tables'), B = await c.box('.s-waiting'); c.setClip({ x: 0, y: A.y - 12, width: c.w, height: B.y + B.height - A.y + 60 }); }
  await c.region('board', '.s-tables');
  await c.start('table');
  await c.rec(0.4);
  for (const w of all.slice(4)) { c.cue('place', 0.6); await c.click(g(w)); await c.rec(0.5); }
  c.mark('check');
  await c.click(c.loc('.z-tools button').filter({ hasText: 'Check seats' }), { mark: false, dom: true });
  await c.rec(1.6);
  await c.stop(); await c.close();
};

// ---------- Party games
takes.eyes = () => party('eyes', ['Kangaroo', 'Pancake', 'Pirate', 'Penguin'], '111', 0.7, { css: '.a-hint{visibility:hidden!important}' });

const idOf = (bank: any, t: string) => { for (let i = 0; i < bank.size; i++) if (bank.text(i) === t) return i; throw new Error('no prompt ' + t); };

takes.scale = async () => {
  const spot = 72;
  const c = await open('where-it-lands', { seed: 3, w: 420, h: 560, room: 520, portrait: false, dpr: 2.5, speed: 'normal', css: PAD + '.w-table{flex:none!important;gap:18px!important}.w-end{min-height:0!important}.w-table>.z-heading>p{min-height:0!important}.w-slider{--w-thick:110px!important}', patch: { turn: { prompt: idOf(scales, 'A nibble'), flipped: false, spot, guesses: [] } } });
  await c.freeze();
  await quiet(c, c.btn('Show the spot'));
  await quiet(c, c.btn('Hide spot'));
  await around(c, ['.w-table'], 14);
  await c.region('board', '.w-slider');
  const r = await c.box('.w-rail');
  const P = (v: number) => ({ x: r.x + (r.width * v) / 100, y: r.y + r.height / 2 });
  await c.start('scale');
  await c.rec(0.4);
  c.cue('slideLong', 0.6);
  await drag(c, [P(30), P(84)], 1.1, { hold: 0.15, release: false });
  c.cue('slide', 0.5);
  await c.rec(0.6, (i, n) => { const p = P(84 + (spot + 1 - 84) * ease((i + 1) / n)); return c.page.mouse.move(p.x, p.y); });
  await c.page.mouse.up(); await c.page.mouse.move(1, 1);
  await c.rec(0.4);
  c.mark('lock');
  await c.click(c.btn('Lock in'));
  await c.rec(1.8);
  await c.stop(); await c.close();
};

takes.links = async () => {
  const words = ['Lemon', 'Parrot', 'Ladder', 'Clock', 'Treasure', 'Piano', 'Carrot', 'Scarf', 'Ship', 'Mirror', 'Cloud', 'Hammer'];
  const picks = [1, 4, 8];
  const c = await open('link-a-few', { seed: 3, w: 460, h: 700, dpr: 2.2, speed: 'normal', css: PAD, patch: { board: words.map((w) => idOf(links, w)) }, replay: [{ seat: 0, move: ['link', picks] }] });
  await c.freeze(); await c.skip(800, 100);
  await around(c, ['.z-heading', '.l-words'], 12);
  await c.region('board', '.l-words');
  await c.start('links');
  await c.rec(0.5);
  for (const i of [8, 1, 4]) { c.cue('tok', 0.6); await c.click(cell(i)); await c.rec(0.6); }
  c.mark('lock');
  await c.click(c.btn('Lock in'), { mark: false, dom: true });
  await c.rec(1.8);
  await c.stop(); await c.close();
};

takes.draw = async () => {
  const bank = promptBank(drawText);
  const id = idOf(bank, 'Sailboat');
  const rest = bank.deck('travel')!.ids.filter((i: number) => i !== id);
  const stack = [id, rest.find((i: number) => bank.level(i) === 2), rest.find((i: number) => bank.level(i) === 3)];
  const c = await open('watch-me-draw', { w: 480, h: 600, dpr: 2.6, speed: 'normal', css: PAD, after: { deal: { stack } } });
  await c.freeze();
  await quiet(c, c.btn(/^Getting around/));
  await quiet(c, c.btn('Start turn'));
  await quiet(c, c.btn('Show me'));
  await quiet(c, c.btn(/Easy · 1 point/));
  await c.skip(3600, 100);
  await c.until(() => c.loc('.z-turn-card[data-tone="card"]').count());
  await c.skip(400, 100);
  const pad = c.frame.getByRole('application', { name: /Drawing pad/ });
  const b = await c.box(pad);
  await around(c, ['.w-face'], 10);
  await c.region('board', pad);
  // A hand-drawn sailboat, stroke by stroke, in a 0..100 box.
  const S = Math.min(b.width, b.height) * 0.86, ox = b.x + (b.width - S) / 2, oy = b.y + (b.height - S) / 2;
  const wave = (y: number, x0: number, x1: number) => Array.from({ length: 40 }, (_, i) => { const x = x0 + ((x1 - x0) * i) / 39; return [x, y + 2.5 * Math.sin(x / 4)]; });
  const arc = (cx: number, cy: number, r: number, a0 = 0, a1 = 360) => Array.from({ length: 25 }, (_, i) => { const a = ((a0 + ((a1 - a0) * i) / 24) * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
  const strokes: number[][][] = [
    [[18, 68], [82, 68], [70, 82], [30, 82], [18, 68]],
    [[50, 68], [50, 10]],
    [[54, 14], [80, 60], [54, 60], [54, 14]],
    [[46, 24], [46, 60], [26, 60], [46, 24]],
    [[50, 10], [50, 2], [62, 6], [50, 10]],
    wave(90, 8, 92),
    arc(16, 18, 8),
  ];
  await c.start('draw');
  await c.rec(0.3);
  const m = c.page.mouse;
  for (const [k, st] of strokes.entries()) {
    const pts: { x: number; y: number; l: number }[] = []; let L = 0;
    st.forEach(([x, y], i) => { const X = ox + (x / 100) * S, Y = oy + (y / 100) * S; if (i) L += Math.hypot(X - pts[i - 1].x, Y - pts[i - 1].y); pts.push({ x: X, y: Y, l: L }); });
    await m.move(pts[0].x, pts[0].y); await m.down();
    c.cue('scribble', 0.5, (k % 4) - 2);
    let j = 1;
    await c.rec(Math.max(0.2, (L / S) * 0.42), async (i, n) => {
      const e = ((i + 1) / n) * L;
      while (j < pts.length && pts[j].l <= e) { await m.move(pts[j].x, pts[j].y); j++; }
      if (j < pts.length) { const a = pts[j - 1], z = pts[j], u = (e - a.l) / (z.l - a.l || 1); await m.move(a.x + (z.x - a.x) * u + Math.sin(e / 9) * 0.8, a.y + (z.y - a.y) * u); }
    });
    await m.up();
    await c.rec(0.07);
  }
  await m.move(1, 1);
  c.mark('done');
  await c.rec(0.8);
  await c.stop(); await c.close();
};

takes.rail = async () => {
  const s = sim('branch-line');
  const o = { count: 4, settings: { talk: 'aloud', record: true }, level: 'hard', seed: 4 };
  const r = await s.play(await s.start(o));
  const at = r.log.findIndex((l: any, i: number) => l.seat === 0 && r.hist[i].state.plays.length >= 4);
  await run('rail', 'branch-line', { ...o, at, n: Math.min(7, r.log.length - at - 1), gap: 0.6, h: 900, tight: false, clip: ['.bl-map'], tap: (mv: any) => (typeof mv[1] === 'number' ? `.bl-map ${cell(mv[1])}` : null) });
};

// ---------- Board games
takes.gammon = () => run('gammon', 'backgammon', { seed: 2, level: 'easy', at: 10, n: 2, gap: 1.9, w: 480, h: 640, clip: ['.b-board', '.z-dice'], region: '.b-board' });
takes.color = () => run('color', 'color-claim', { seed: 10, level: 'easy', at: 10, n: 5, gap: 0.85, clip: ['.z-seats', '.c-palette'], region: '.z-cells', tap: (mv: any) => `.c-swatch:nth-of-type(${mv[1] + 1})`, tapY: 34 });
takes.marbles = () => run('marbles', 'chinese-checkers', { seed: 4, count: 4, at: 24, n: 3, gap: (_: any, k: number) => (k ? 1.1 : 2.4), clip: ['.z-cells'], tap: (mv: any) => cell(mv[1].from) });
takes.sura = () => run('sura', 'surakarta', { seed: 6, level: 'easy', at: 14, n: 3, gap: 1.4, clip: ['.z-seats', '.z-cells'], region: '.z-cells', tap: (mv: any) => cell(mv[1].from) });

// ---------- Card games
const CARDS = ['.z-table', '.z-hand'];
const NOHINT = '.z-board > .z-status{display:none!important}';
takes.sol2 = () => sol('sol2', 2, { from: 50, n: 9, gap: 0.45, drags: 2, extra: 90 });
takes.hearts = () => run('hearts', 'hearts', { seed: 21, count: 4, at: 16, n: 8, gap: (_: any, k: number) => (k % 4 === 3 ? 1.5 : 0.4), css: NOHINT, clip: CARDS, tap: card, tapX: 16, tapY: 40 });
takes.peaks = () => run('peaks', 'three-peaks', { seed: 21, settings: { level: 'easy' }, at: 4, n: 10, gap: 0.38, w: 480, clip: ['.z-stats', '.z-table'], region: '.z-table', tap: (mv: any) => `.tp-spot:nth-child(${mv[1] + 1})` });
takes.crib = () => run('crib', 'cribbage', { seed: 13, at: 26, n: 3, gap: (_: any, k: number) => (k === 2 ? 1.8 : 0.9), css: NOHINT, clip: ['.cr-board', '.z-hand'], tap: card });
takes.eights = () => run('eights', 'crazy-eights', { seed: 17, count: 2, at: 4, n: 5, gap: 0.8, css: NOHINT, clip: CARDS, tap: card });
takes.carry = () => run('carry', 'carryover', { seed: 2, level: 'easy', at: 3, n: 3, gap: (_: any, k: number) => (k === 1 ? 0.6 : 1.6), css: NOHINT, clip: ['.z-seats', '.z-hand'], tap: card, tapX: 20 });
