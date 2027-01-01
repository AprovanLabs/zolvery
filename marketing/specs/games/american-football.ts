import { video, drag, type Take, type Cap } from 'kit';
import * as F from 'repo/games/american-football/field';
import * as P from 'repo/games/american-football/plan';

const reach = (c: Cap) => c.fev(() => {
  const el: any = [...document.querySelectorAll('*')].find((e) => Object.keys(e).some((k) => k.startsWith('__reactFiber')));
  for (let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber'))!]; f; f = f.return) {
    const v = f.memoizedProps?.value;
    if (v && typeof v.tick === 'function') { (window as any).run = v; return; }
  }
  throw new Error('no run');
});

function chance(seed: number): any {
  let a = (seed * 2654435761) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (x: number, y: number) => x + Math.floor(next() * (y - x + 1)), pick: (l: any[]) => l[Math.floor(next() * l.length)] };
}

type Down = {
  seed: number; los: number; poss?: number; atk: P.Plan; cov: P.Plan;
  /** Receiver to throw to and the step to let go on. */
  to?: number; when?: number;
  /** Players whose lines are drawn on camera. */
  draw?: number[];
  set?: Partial<F.State>;
  tail?: number;
};

/** Plays one down offline and keeps every step. */
function rehearse(o: Down) {
  const r = chance(o.seed), s = F.start(2, r), poss = o.poss ?? 0;
  Object.assign(s, { poss, drive: poss ? 2 : 1, n: 3, lead: poss ? [1, 0] : [0, 1], los: o.los, snap: o.los, first: Math.min(100, o.los + 10) }, o.set);
  s.own = s.own.map((_, i) => ((i < 5) === !poss ? 0 : 1));
  for (let i = 0; i < 10; i++) { s.x[i] = Math.min(o.los + P.LINEUP[i][0], 107); s.y[i] = P.LINEUP[i][1]; }
  s.bx = s.x[0]; s.by = s.y[0];
  const a = P.copyPlan(o.atk), d = P.copyPlan(o.cov);
  a.ctrl = poss ? -1 : 0; d.ctrl = poss ? 4 : -1;
  const mine = poss ? d : a, theirs = poss ? a : d;
  // The sketch starts without the lines drawn on camera.
  const before = P.copyPlan(mine);
  for (const i of o.draw ?? []) before.jobs[i] = poss ? P.job(P.ZONE, [[8, 26]]) : P.job();
  s.plans = poss ? [P.pack(a), P.pack(before)] : [P.pack(before), P.pack(d)];
  s.t = 2;
  const film: F.State[] = [structuredClone(s)];
  F.step(s, [F.input({}, F.CMD.ready, 1, 0, F.planBody(s, 0, mine)), F.input({}, F.CMD.ready, 1, 1, F.planBody(s, 1, theirs))], r);
  film.push(structuredClone(s));
  let cmd = F.input({}, 0, 1), thrown = -1, caught = -1;
  while (s.phase !== 'dead') {
    if (s.phase === 'live' && o.to && s.t === o.when && s.ball === 0) {
      const [x, y] = F.lead(s, o.to, 1);
      cmd = F.input({}, F.CMD.throw, 2, 0, F.throwBody(x, y, 60, o.to));
    }
    const b = s.ball;
    F.step(s, [cmd, F.input({}, 0, 1, 1)], r);
    if (b === 0 && s.ball === 1) thrown = film.length;
    if (b === 1 && s.ball === 2) caught = film.length;
    film.push(structuredClone(s));
  }
  return { film, mine, thrown, caught, live: film.findIndex((f) => f.phase === 'live'), end: film[film.length - 1] };
}

/** Shows a rehearsed down in the live view, with real strokes and a real throw. */
function down(o: Down): Take {
  const { film, mine, thrown, caught, live } = rehearse(o);
  const cam = Math.min(o.los - 10, 75);
  const at = (c: Cap) => c.fev(() => (window as any).at as number);
  const jump = (c: Cap, k: number) => c.fev((k) => { (window as any).at = k; }, k);
  return {
    open: { seed: 1, w: 480, h: 860, dpr: 2.4, level: 'easy' },
    crop: '.z-arena-svg', pad: 4,
    async setup(c) {
      await c.freeze();
      await reach(c);
      await c.click(c.btn(/^Start/).first(), { mark: false });
      await c.until(() => c.loc('.z-arena[data-live]').count());
      await c.fev(([film, thrown]: any) => {
        const w = window as any, r = w.run;
        w.at = 0; w.go = false; w.fired = false;
        Object.assign(r.state, structuredClone(film[0]));
        r.input = (i: any) => { if (i[4] === 3) w.fired = true; return true; };
        r.tick = () => {
          // Hold the throw until the hand lets go.
          if (w.go && w.at < film.length - 1 && !(w.at === thrown - 1 && !w.fired)) w.at++;
          Object.assign(r.state, structuredClone(film[w.at]));
          return true;
        };
        r.tick();
      }, [film, o.to ? thrown : -1]);
      await c.skip(400);
    },
    async play(c) {
      const B = await c.box('.fb-grab'), u = B.width / 36;
      const spot = (x: number, y: number) => ({ x: B.x + y * u, y: B.y + (cam + 41 - x) * u });
      const base = o.poss ? 5 : 0;
      if (o.draw) {
        await c.rec(0.2);
        for (const i of o.draw) {
          const p = await c.mid(`[data-man="${base + i}"]`);
          c.cue('scribble', 0.6);
          await drag(c, [p, ...mine.jobs[i].pts.map(([x, y]) => spot(o.los + x, y))], 0.55);
          await c.rec(0.1);
        }
        await c.rec(0.2);
      }
      c.mark('snap');
      await c.click('.fb-go', { dom: true, mark: false });
      await jump(c, live - 6);
      await c.fev(() => { (window as any).go = true; });
      await c.recUntil(async () => (await at(c)) >= live, 2);
      c.mark('live');
      if (o.to) {
        await c.recUntil(async () => (await at(c)) >= thrown - 10, 4);
        const p = await c.mid(`[data-man="${o.to}"]`);
        await c.page.mouse.move(p.x, p.y);
        await c.page.mouse.down();
        await c.rec(0.45, (i) => c.finger(p.x, p.y, !i));
        await c.recUntil(async () => (await at(c)) >= thrown - 1, 1);
        await c.page.mouse.up();
        await c.page.mouse.move(1, 1);
        await c.fev(() => { (window as any).fired = true; });
      }
      await c.recUntil(async () => (await at(c)) >= thrown, 4);
      c.mark('throw');
      if (caught > 0) { await c.recUntil(async () => (await at(c)) >= caught, 4); c.mark('catch'); }
      await c.recUntil(async () => (await at(c)) >= film.length - 1, 8);
      c.mark('end');
      await c.rec(o.tail ?? 1);
    },
  };
}

const downs: Record<string, Down> = {
  a: { seed: 1, los: 65, atk: P.BOOK.deep[1], cov: P.BOOK.man[0], to: 2, when: 24, draw: [3, 2] },
  b: { seed: 25, los: 68, poss: 1, atk: P.BOOK.deep[0], cov: P.BOOK.blitz[0], draw: [1], set: { scores: [7, 0] }, tail: 1.2 },
  c: { seed: 1, los: 78, atk: P.BOOK.deep[0], cov: P.BOOK.man[0], to: 3, when: 36, set: { drive: 3, scores: [7, 10], down: 2, left: 3 }, tail: 1.4 },
};

export default video({
  hook: 'Sketch a route for each receiver',
  caption: 'Both sides draw their play in secret before every snap. Up to six people can play online.',
  takes: { a: down(downs.a), b: down(downs.b), c: down(downs.c) },
  parts: [
    { take: 'a', seg: [[0.1, 'snap', 1.2], ['live+0.5', 'end+0.6', 1.2]], cap: 'Then throw to the open receiver' },
    { take: 'b', seg: [[0.1, 'snap', 1], ['throw-0.9', 'end+0.9']], cap: 'Blitz on defense to force a pick' },
    { take: 'c', from: 'throw-0.8', to: 'end', cap: 'A deep catch in stride wins the game' },
  ],
  find: {
    // Tries other seeds for one staged down.
    seeds(_, k = 'a', count = '30') {
      for (let seed = 1; seed <= +count; seed++) {
        const { film, end, thrown, caught, live } = rehearse({ ...downs[k], seed });
        console.log(k, seed, end.call, '+' + end.gain, 'throw', thrown - live, 'catch', caught - live, 'end', film.length - live, 'carrier', end.carrier);
      }
    },
  },
});
