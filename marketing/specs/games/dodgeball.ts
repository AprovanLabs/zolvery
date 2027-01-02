import { video } from 'kit';
import type { SportSpot } from 'zolvery';
import * as D from 'repo/games/dodgeball/play';
import { seeded, show, stage, tell, type Act } from './shared/jan1-sports-b';

const { sport, held, threat, meter } = D;
/** A place `d` from the player's own end. */
const at = (i: number, d: number, y: number): SportSpot => ({ x: i < 3 ? d : D.W - d, y });

type Plan = {
  to: SportSpot; k: number; sway: number;
  aim?: number; miss?: number;
  /** How to meet a throw: catch it, dodge toward y, or stand and take it. */
  meet?: 'catch' | number;
};

/** A match under way with every player scripted. `spots` are distances from each player's own end. */
function match(scores: number[], clock: number, spots: number[][], seed = 5) {
  const s = D.start(D.GOAL, seeded(seed), 6);
  const g = stage(s, D.step, seed);
  g.until((s) => s.phase === 'play');
  s.scores = scores;
  s.clock = clock * 60;
  const balls = D.balls(s);
  const plan: Plan[] = spots.map(([d, y], i) => {
    g.put(i, at(i, d, y));
    return { to: at(i, d, y), k: 0.8, sway: 30 };
  });
  plan[0].sway = 0;
  const act = (i: number): Act => {
    const o = plan[i], p = s.p[i], b = held(s, i);
    const t = threat(s, i);
    if (t && o.meet === 'catch' && !b && t.soon <= 7 && !s.grab[i]) {
      if (!i) g.tap();
      return { main: true };
    }
    if (t && typeof o.meet === 'number' && t.soon <= 10 && !p.rest) {
      if (!i) g.tap();
      const v = Math.hypot(t.ball.vx, t.ball.vy), ux = t.ball.vx / v, uy = t.ball.vy / v;
      const turn = Math.sign(ux) * o.meet;
      o.meet = undefined;
      o.to = { x: p.x - uy * turn * 120, y: p.y + ux * turn * 120 };
      return { alt: true, x: -uy * turn, y: ux * turn };
    }
    if (b && o.aim !== undefined) {
      const q = s.p[o.aim], d = Math.hypot(q.x - p.x, q.y - p.y);
      const way = { x: (q.x - p.x) / d, y: (q.y - p.y) / d };
      b.at = o.aim;
      if (!b.m.rise) { if (!i) g.tap(); return { ...way, main: true, held: true }; }
      const down = b.m.rise + 1 < meter.peak + (o.miss ?? 0);
      if (!down) { o.aim = undefined; g.roll(0.5); }
      return { ...way, held: down };
    }
    const w = (s.t + i * 50) / 45;
    return { to: { x: o.to.x + Math.sin(w * 0.7) * o.sway * 0.6, y: o.to.y + Math.sin(w) * o.sway }, k: o.k };
  };
  s.seats.forEach((t, k) => g.hand(k, () => act(t.on)));
  const give = (i: number, n: number) => { sport.take(s, i, g.random, balls[n]); balls[n].m.rel = 2; balls[n].age = 20; };
  const lie = (n: number, p: SportSpot) => Object.assign(balls[n], { x: p.x, y: p.y, vx: 0, vy: 0 });
  const ice = (i: number, left = 4.5) => { sport.freeze(s, i); s.p[i].stun = left * 60; };
  const walk = (i: number, d: number, y: number, k = 0.9) => Object.assign(plan[i], { to: at(i, d, y), k });
  const fire = (i: number, aim: number, miss = 0) => Object.assign(plan[i], { aim, miss });
  const meet = (i: number, m: Plan['meet']) => { plan[i].meet = m; };
  const scored = (name: string, who: number) => {
    const was = s.scores.join();
    g.until((s) => s.scores.join() !== was, 200);
    if (s.pop[0] !== who) throw new Error(`${name}: ${s.call} on ${s.pop[0]}`);
    g.mark(name);
  };
  const begin = () => { g.wait(10); g.go(); };
  /** Shows the two seats of an ordinary match. */
  const end = (tail: number) => {
    if (s.over) { s.show = 200; s.pop[2] = 120; }
    const f = g.rest(tail);
    for (const x of f.frames) x.seats = x.seats.slice(0, 2);
    return f;
  };
  return { s, g, give, lie, ice, walk, fire, meet, scored, begin, end };
}

const scenes = {
  // Sidestep a throw, grab a ball, and hit back.
  a() {
    const { s, g, give, lie, walk, fire, meet, scored, begin, end } = match([3, 2], 84, [[200, 220], [190, 90], [180, 480], [250, 250], [190, 90], [200, 460]]);
    give(3, 0); give(5, 1);
    lie(2, at(0, 250, 370));
    walk(3, 320, 230);
    walk(0, 220, 235, 0.6);
    walk(1, 230, 110, 0.6);
    meet(0, 1);
    begin();
    g.wait(12);
    fire(3, 0);
    g.until((s) => s.p[0].dash > 0);
    g.wait(16);
    walk(0, 250, 370, 1);
    g.until((s) => held(s, 0));
    walk(0, 330, 350);
    walk(4, 230, 110);
    walk(3, 240, 260);
    walk(5, 250, 450, 0.6);
    g.wait(40);
    fire(0, 3);
    scored('hit', 3);
    walk(0, 230, 330, 0.7);
    walk(1, 260, 130, 0.6);
    return end(1.5);
  },
  // A teammate goes down, and a catch brings both back.
  b() {
    const { g, give, lie, ice, walk, fire, meet, scored, begin, end } = match([5, 5], 58, [[200, 290], [230, 120], [210, 450], [270, 300], [290, 130], [220, 450]]);
    ice(2, 4.8);
    give(3, 0); give(4, 1);
    lie(2, at(3, 320, 470));
    walk(0, 230, 260, 0.7);
    walk(3, 320, 280, 0.7);
    walk(5, 320, 470, 0.7);
    meet(0, 'catch');
    begin();
    fire(4, 1);
    scored('lost', 1);
    walk(4, 220, 130, 0.7);
    walk(0, 220, 300, 0.8);
    g.wait(30);
    fire(3, 0);
    scored('caught', 0);
    walk(1, 310, 150);
    walk(2, 310, 420);
    walk(0, 270, 280, 0.8);
    walk(3, 210, 280);
    g.wait(50);
    fire(0, 4);
    scored('hit', 4);
    return end(1.1);
  },
  // One catch wins it.
  c() {
    const { g, give, ice, walk, fire, meet, scored, begin, end } = match([8, 9], 21, [[210, 360], [220, 90], [200, 490], [250, 300], [230, 110], [240, 450]]);
    ice(2, 4.5);
    give(3, 0); give(4, 1); give(5, 2);
    walk(4, 310, 130);
    walk(5, 320, 430);
    walk(3, 320, 280, 0.6);
    walk(0, 230, 370, 0.7);
    meet(1, 1);
    meet(0, -1);
    begin();
    g.wait(10);
    fire(4, 1);
    g.wait(24);
    fire(5, 0);
    g.wait(50);
    walk(1, 190, 100, 1);
    g.wait(10);
    walk(0, 240, 320, 0.8);
    g.wait(25);
    meet(0, 'catch');
    fire(3, 0);
    scored('caught', 0);
    walk(0, 260, 310, 0.5);
    walk(2, 280, 470, 0.6);
    return end(1.5);
  },
};
const films = { a: scenes.a(), b: scenes.b(), c: scenes.c() };
// Leave out the countdown under each ball carrier.
const look = { open: { css: '[data-timer=hold]{display:none}' } };
// The court is tall, so trim its empty ends.
const view = { from: 0.05, to: 'end', crop: [0, 0.1, 1, 0.8] as [number, number, number, number] };

export default video({
  hook: 'Catching a throw is worth two points',
  caption: 'Three on three dodgeball. A hit freezes a player for five seconds, and up to six people can play online.',
  takes: { a: show(films.a, look), b: show(films.b, look), c: show(films.c, look) },
  parts: [
    { take: 'a', ...view, cap: 'Sidestep a throw and hit them back' },
    { take: 'b', ...view, cap: 'Catch a throw to free frozen teammates' },
    { take: 'c', ...view, cap: 'One last catch wins the game' },
  ],
  find: {
    scenes() { for (const [k, f] of Object.entries(films)) tell(k, f); },
  },
});
