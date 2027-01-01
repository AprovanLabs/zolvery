import { video, drag, type Take, type Cap } from 'kit';
import { toShot } from 'zolvery';
import { COURSES, ground } from 'repo/games/mini-golf/course';

async function lens(c: Cap) {
  const m: number[] = await c.fev(() => {
    const t = (document.querySelector('.z-shots-table > g') as any).getScreenCTM();
    return [t.a, t.b, t.c, t.d, t.e, t.f];
  });
  return ([x, y]: number[]) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
}

const exact = (c: Cap, move: any) => c.ev((move) => {
  const rules = (window as any).cap.rules, call = (rules.plain ??= rules.call);
  rules.call = (op: string, a: any) => call.call(rules, op, op === 'move' && a.seat === 0 ? { ...a, move } : a);
}, move);

const holes = [5, 3, 4, 1, 8].map((i) => COURSES[i]);

/** One putt on hole `n` of the course. `pull` is where the drag starts, in table units. */
function putt(n: number, shot: any, o: { pull: number[]; swing?: number; after?: number }): Take {
  const from = holes[n].tee;
  const roll = ground(holes[n]).roll([from], 0, shot);
  const card = holes.slice(0, n).map((h) => h.par);
  return {
    open: {
      seed: 1, count: 1, w: 500, h: 900, dpr: 2.4, speed: 'normal',
      patch: { holes, at: n, balls: [from], strokes: [0], cards: [card], replays: { count: 6, recent: [] } },
    },
    crop: '.z-shots-table', pad: 0,
    setup: (c) => c.skip(600),
    async play(c) {
      const at = await lens(c);
      await exact(c, ['putt', shot]);
      await c.rec(0.2);
      const B = await c.box('.z-shots-table'), side = Math.max(B.width, B.height);
      // A shorter pull than the shot needs keeps the finger on the course.
      const len = 16 + Math.max(130, Math.min(220, side * 0.32)) * 0.7;
      const a = at(o.pull), ang = Math.atan2(shot.y, shot.x);
      const back = (k: number, f: number) => {
        const b = at([o.pull[0] - Math.cos(ang + k) * 100, o.pull[1] - Math.sin(ang + k) * 100]);
        const l = Math.hypot(b.x - a.x, b.y - a.y);
        return { x: a.x + ((b.x - a.x) / l) * len * f, y: a.y + ((b.y - a.y) / l) * len * f };
      };
      const k = o.swing ?? 0.3;
      await drag(c, [a, back(k, 0.5), back(-k / 3, 0.9), back(0, 1)], 1.1, { hold: 0.1, end: 0.25 });
      c.mark('shot');
      await c.rec((0.12 + roll.time) / 1.2 + 0.05);
      c.mark('rest');
      await c.rec(0.15);
      await c.fev(() => { (window as any).__clock.step = async () => 0; });
      await c.rec(o.after ?? 1);
    },
  };
}

const follow = { from: 0.1, to: 'end', aspect: 0.75, cam: [{ at: 0, y: 1, over: 0 }, { at: 'shot', y: 0, over: 1 }] };

export default video({
  hook: 'Finish the course in the fewest strokes',
  caption: 'Mini golf for up to four, with a new course every round and five shared holes each day.',
  takes: {
    a: putt(0, { x: 10000, y: -2484, power: 980 }, { pull: [680, 280] }),
    b: putt(1, { x: 10000, y: -1584, power: 980 }, { pull: [640, 270], swing: -0.3 }),
    c: putt(2, { x: 8678, y: -10000, power: 980 }, { pull: [700, 140], swing: -0.25, after: 1.2 }),
  },
  parts: [
    { take: 'a', ...follow, cap: 'Drag back and let go to putt' },
    { take: 'b', ...follow, cap: 'Red bumpers speed the ball up' },
    { take: 'c', ...follow, cap: 'Bank around the pond for a hole in one' },
  ],
  find: {
    // Holes in one from the tee of a classic hole, quickest first.
    aces(_s, i = '0') {
      const c = COURSES[+i], g = ground(c), out: any[] = [];
      for (let k = -200; k <= 200; k++) for (let p = 0.3; p <= 1.001; p += 0.04) {
        const a = (k * Math.PI) / 400, shot = toShot(Math.cos(a), Math.sin(a), p);
        const r = g.roll([c.tee], 0, shot, { until: 4 });
        if (r.drops[0]?.hole >= 0) out.push({ shot, t: r.drops[0].t, hits: r.hits.length });
      }
      out.sort((a, b) => a.t - b.t);
      console.log(c.name, out.length);
      for (const o of out.filter((_, j) => j % Math.ceil(out.length / 12) === 0)) console.log(JSON.stringify(o.shot), o.t.toFixed(1), o.hits);
    },
  },
});
