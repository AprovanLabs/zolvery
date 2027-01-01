import { video, drag, type Take, type Cap } from 'kit';
import * as T from 'repo/games/sling-puck/table';
import { choose } from 'repo/games/sling-puck/bot';

const reach = (c: Cap) => c.fev(() => {
  const el: any = [...document.querySelectorAll('*')].find((e) => Object.keys(e).some((k) => k.startsWith('__reactFiber')));
  for (let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber'))!]; f; f = f.return) {
    const v = f.memoizedProps?.value;
    if (v && typeof v.tick === 'function') { (window as any).run = v; return; }
  }
  throw new Error('no run');
});
const now = (c: Cap) => c.fev(() => (window as any).run.state);

async function lens(c: Cap) {
  const m: number[] = await c.fev(() => {
    const t = (document.querySelector('.z-arena-svg > g') as any).getScreenCTM();
    return [t.a, t.b, t.c, t.d, t.e, t.f];
  });
  return (x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
}

const theirs = [[760, 100], [720, 450], [640, 160], [800, 380], [640, 490], [800, 180], [700, 50], [620, 400]];

type Scene = { seed: number; mine: number[][]; shots: number; draw: number; gap: number; tail: number; scores?: number[]; rival?: number; level?: string; clock?: number };

/** Plays Maya's side by hand from a set layout. `rival` is how far off the gap Theo's first shot goes. */
function sling(o: Scene): Take {
  return {
    open: { seed: o.seed, w: 480, h: 860, dpr: 2.4, level: o.level ?? 'easy' },
    crop: '.z-arena-svg', pad: 6,
    async setup(c) {
      await reach(c);
      await c.click(c.btn(/^Start/).first(), { mark: false });
      await c.until(() => c.loc('.z-arena[data-live]').count());
      await c.fev(([spots, scores, rival, clock]: any) => {
        const r = (window as any).run;
        while (r.state.phase !== 'play') r.tick();
        const s = r.state;
        s.p = spots.map(([x, y]: number[]) => ({ x, y, vx: 0, vy: 0 }));
        s.clock = clock;
        if (scores) { s.scores = scores; s.round = 3; }
        s.hands[1].age = 30;
        // Steer the rival's aim, and correct Maya's so her shots find the gap.
        const tick = r.tick.bind(r), input = r.input.bind(r), w = window as any;
        r.tick = () => {
          const h = r.state.hands[1];
          h.luck = [rival, 0.5, rival ? 1 : 0.8];
          if (rival && r.state.left[0] <= 2 && h.on < 0) h.age = 0;
          return tick();
        };
        r.input = (i: any) => input(w.aim && i[6] >= 0 ? [...i.slice(0, 7), ...w.aim] : i);
        r.many.delay(3000); r.many.delay = () => {};
      }, [[...o.mine, ...theirs].slice(0, 10), o.scores, o.rival ?? 1.6, o.clock ?? 2600]);
      await c.skip(100);
    },
    async play(c) {
      const at = await lens(c), B = await c.box('.sling-grab');
      await c.rec(0.2);
      for (let k = 0; k < o.shots + (o.scores ? 3 : 0); k++) {
        const s = await now(c);
        if (s.phase !== 'play') break;
        let i = choose(s, 0);
        if (i < 0) { await c.rec(0.3); i = choose(await now(c), 0); }
        if (i < 0) break;
        const b = (await now(c)).p[i], a = at(b.x, b.y);
        const long = Math.max(B.width, B.height);
        const far = Math.max(56, Math.min(140, Math.min(Math.max(80, Math.min(140, long * 0.17)), c.h - a.y - 16)));
        const pull = T.aimAt(0, T.anchorFor(b.y), T.MID, 0.9), size = Math.hypot(pull[0], pull[1]);
        const e = at(b.x + pull[0] * 100, b.y + pull[1] * 100), l = Math.hypot(e.x - a.x, e.y - a.y);
        const len = 8 + far * size, ux = (e.x - a.x) / l, uy = (e.y - a.y) / l;
        const go = (f: number, off = 0) => ({ x: a.x + ux * len * f - uy * off, y: a.y + uy * len * f + ux * off });
        await c.fev((aim) => { (window as any).aim = aim; }, pull.map((v) => Math.round(v * 1000)));
        await drag(c, [a, go(0.6, k % 2 ? 14 : -14), go(1)], o.draw, { hold: 0.1, end: 0.1 });
        c.mark('s' + k);
        if (o.scores && s.left[0] === 1) {
          if (await c.recUntil(async () => (await now(c)).phase !== 'play', 0.8)) break;
        } else await c.rec(o.gap);
      }
      
      await c.rec(o.tail);
    },
  };
}

export default video({
  hook: 'Clear every puck off your side first',
  caption: 'Sling puck for two, both shooting at once. The first to win two rounds takes the match.',
  takes: {
    a: sling({ seed: 1, mine: [[300, 280], [330, 130], [340, 430], [250, 380], [260, 180]], shots: 3, draw: 0.6, gap: 0.6, tail: 0.3 }),
    b: sling({ seed: 4, mine: [[300, 200], [320, 380], [360, 280]], shots: 4, draw: 0.4, gap: 0.45, tail: 0.3, rival: 0, level: 'medium', clock: 1800 }),
    c: sling({ seed: 2, mine: [[320, 160], [300, 400], [380, 280]], shots: 3, draw: 0.4, gap: 0.45, tail: 1.4, scores: [1, 1], clock: 1500 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Pull back on the band and let go' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Your rival slings them right back' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Send your last puck through to win' },
  ],
});
