import { video } from 'kit';
import { gapToLine, type SportSpot } from 'zolvery';
import { CX, MID } from 'repo/games/whirlabout/arenas';
import * as W from 'repo/games/whirlabout/play';
import { seeded, show, stage, tell, type Act } from './shared/staged-sports';

const { sport } = W;
/** A place measured from the middle of the lawn. */
const at = (x: number, y: number): SportSpot => ({ x: CX + x, y: MID + y });

type Plan = {
  to: SportSpot; k: number; sway: number;
  /** The rival this player aims at. */
  aim: number;
  press?: boolean;
  /** Which way to dash when a spinner comes: 1 or -1 aside, or 'through' it. */
  dodge?: number | 'through';
};

/** A round under way with four scripted players. */
function round(arena: string, scores: number[], spots: number[][], seed = 3) {
  const s = W.start('usual', arena, spots.length, seeded(seed));
  const g = stage(s, W.step, seed);
  g.until((s) => s.phase === 'play');
  s.scores = scores;
  s.gifts.next = 1e6;
  const plan: Plan[] = spots.map(([x, y], i) => {
    g.put(i, at(x, y));
    return { to: at(x, y), k: 0.8, sway: i ? 14 : 0, aim: -1 };
  });
  // Each scripted player keeps the target chosen for them.
  const aim = sport.aim;
  sport.aim = (st, i, c) => (st === s && plan[i].aim >= 0 && !s.p[plan[i].aim].out ? plan[i].aim : aim(st, i, c));
  const act = (i: number): Act => {
    const o = plan[i], p = s.p[i];
    const t = W.threat(s, i);
    if (o.dodge && t && t.soon <= 6 && !p.rest) {
      if (!i) g.tap();
      const v = Math.hypot(t.ball.vx, t.ball.vy), ux = t.ball.vx / v, uy = t.ball.vy / v;
      const [x, y] = o.dodge === 'through' ? [-ux, -uy] : [-uy * o.dodge, ux * o.dodge];
      o.dodge = undefined;
      o.to = { x: p.x + x * 120, y: p.y + y * 120 };
      return { alt: true, x, y };
    }
    const w = (s.t + i * 50) / 40;
    const go: Act = { to: { x: o.to.x + Math.sin(w * 0.7) * o.sway * 0.6, y: o.to.y + Math.sin(w) * o.sway }, k: o.k };
    if (o.press) {
      o.press = false;
      if (!i) g.tap();
      go.main = true;
    }
    return go;
  };
  s.seats.forEach((_, i) => g.hand(i, () => act(i)));
  const walk = (i: number, x: number, y: number, k = 0.9) => Object.assign(plan[i], { to: at(x, y), k });
  const look = (i: number, j: number) => { plan[i].aim = j; };
  const still = (i: number) => { plan[i].sway = 0; };
  const fire = (i: number, j: number) => {
    if (!W.armed(s, i) || W.action(s, i) !== 'Throw') throw new Error(`${arena}: ${i} can't throw`);
    Object.assign(plan[i], { aim: j, press: true });
  };
  const press = (i: number) => { plan[i].press = true; };
  const dodge = (i: number, way: Plan['dodge']) => { plan[i].dodge = way; };
  const gift = (k: number, x: number, y: number) => Object.assign(s.gifts.at[0], at(x, y), { k });
  const out = (i: number) => { sport.knock(s, i); };
  const bonked = (name: string, ...who: number[]) => {
    g.until((s) => who.every((i) => s.p[i].out), 200);
    if (s.note[3] !== 0) throw new Error(`${arena} ${name}: bonked by ${s.note[3]}`);
    g.mark(name);
  };
  const caught = (i = 0) => g.until((s) => W.armed(s, i) && !s.h[i].a, 200);
  const begin = () => { g.wait(12); g.go(); };
  const end = (tail: number) => { sport.aim = aim; return g.rest(tail); };
  return { s, g, walk, look, still, fire, press, dodge, gift, out, bonked, caught, begin, end };
}

const scenes = {
  // Dash through a throw, throw back, and catch the spinner.
  a() {
    const { g, walk, look, fire, dodge, gift, bonked, caught, begin, end } = round('clover', [2, 1, 3, 0], [[-250, 20], [110, 20], [270, -200], [270, 200]]);
    gift(W.SEEKER, 0, -200);
    look(0, 1);
    walk(0, -245, 30, 0.4);
    walk(1, 95, 30, 0.5);
    walk(2, 255, -110, 0.5);
    walk(3, 260, 120, 0.5);
    dodge(0, 'through');
    begin();
    g.wait(6);
    fire(1, 0);
    g.until((s) => s.p[0].dash > 0);
    g.mark('dash');
    g.wait(14);
    walk(1, 90, 20, 0.4);
    fire(0, 1);
    bonked('hit', 1);
    dodge(3, 1);
    fire(2, 3);
    walk(0, -110, -20, 0.6);
    caught();
    g.mark('catch');
    look(0, 2);
    walk(0, -80, 0, 0.8);
    walk(2, 170, -20, 0.9);
    g.wait(30);
    fire(0, 2);
    bonked('hit2', 2);
    return end(1);
  },
  // Grab Trio and bonk two rivals with one throw.
  b() {
    const { g, walk, look, fire, gift, bonked, caught, begin, end } = round('clover', [5, 4, 6, 3], [[-270, -200], [130, 20], [110, -90], [260, 210]]);
    gift(W.TRIO, -240, -40);
    look(0, 1);
    walk(0, -235, -10, 0.9);
    walk(1, 90, 0, 0.5);
    walk(2, 75, -112, 0.5);
    walk(3, 250, 160, 0.5);
    begin();
    g.until((s) => s.h[0].k === W.TRIO);
    g.mark('gift');
    walk(0, -225, 0, 0.6);
    g.wait(30);
    fire(0, 1);
    bonked('two', 1, 2);
    walk(0, -90, 0, 1);
    walk(3, 190, 20, 1);
    caught();
    look(0, 3);
    g.wait(24);
    fire(0, 3);
    bonked('three', 3);
    return end(1.2);
  },
  // One rival dodges, a step aside bends the way back through another, and a quick throw wins it.
  c() {
    const { s, g, walk, look, still, fire, press, out, bonked, caught, begin, end } = round('clover', [7, 7, 5, 6], [[-250, -40], [-20, 100], [110, -40], [260, 220]]);
    out(3);
    still(1); still(2);
    look(0, 2);
    walk(0, -250, -40, 0.5);
    walk(1, -40, 95, 0.4);
    walk(2, 100, -40, 0.3);
    begin();
    g.wait(8);
    fire(0, 2);
    g.until((s) => s.f[0].leg > 0);
    walk(2, 100, -160, 1);
    walk(0, -260, 220, 1);
    g.until((s) => s.f[0].leg >= 2 && gapToLine(s.p[1], s.f[0], s.p[0]) < 12, 120);
    walk(0, s.p[0].x - CX, s.p[0].y - MID);
    press(0);
    g.mark('recall');
    bonked('bend', 1);
    walk(2, 60, 0, 1);
    walk(0, -180, 30, 0.8);
    caught();
    look(0, 2);
    g.wait(8);
    fire(0, 2);
    bonked('win', 2);
    return end(1.3);
  },
};
const films = { a: scenes.a(), b: scenes.b(), c: scenes.c() };
// Leave out the countdowns, and move the call at the end of a round clear of the action.
const look = (call = '') => ({ open: { count: 4, css: `[data-timer]{display:none}.z-arena-over{${call}}` } });
/** Shows the stretch of lawn around `mid`, trimming its empty ends. */
const view = (mid: number, h = 0.66) => ({ from: 0.05, to: 'end', crop: [0, +(0.5 - mid / 1040 - h / 2).toFixed(3), 1, h] as [number, number, number, number] });

export default video({
  hook: 'Throw a spinner that flies back to you',
  caption: 'Up to six players throw returning spinners at each other in a garden. One hit knocks a rival out of the round.',
  takes: { a: show(films.a, look()), b: show(films.b, look('top:36%')), c: show(films.c, look('bottom:36%')) },
  parts: [
    { take: 'a', ...view(5), cap: 'Dash through a throw and hit back' },
    { take: 'b', ...view(-5), cap: 'Grab Trio to throw three at once' },
    { take: 'c', crop: view(-40, 0.64).crop, seg: [[0.05, 'recall-0.2', 1.2], ['recall-0.2', 'bend+0.2', 0.75], ['bend+0.2', 'end', 1.15]], cap: 'Pull it back through another rival' },
  ],
  find: {
    scenes() { for (const [k, f] of Object.entries(films)) tell(k, f); },
  },
});
