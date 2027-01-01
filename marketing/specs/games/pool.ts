import { video, drag, type Take, type Cap } from 'kit';
import { toShot } from 'zolvery';
import * as P from 'repo/games/pool/table';

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Maps table units to the page. */
async function lens(c: Cap) {
  const m: number[] = await c.fev(() => {
    const t = (document.querySelector('.z-shots-table > g') as any).getScreenCTM();
    return [t.a, t.b, t.c, t.d, t.e, t.f];
  });
  return ([x, y]: number[]) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
}

/** Makes the next shot the controls send the exact one chosen. */
const exact = (c: Cap, move: any) => c.ev((move) => {
  const rules = (window as any).cap.rules, call = (rules.plain ??= rules.call);
  rules.call = (op: string, a: any) => call.call(rules, op, op === 'move' && a.seat === 0 ? { ...a, move } : a);
}, move);

/** One shot from move `at` of a seeded match, framed on the stretch of table it uses. */
function shot(seed: number, at: number, o: { shot?: any; swing?: number; after?: number } = {}): Take {
  let st: any, move: any, roll: any;
  return {
    open: { seed, level: 'medium', w: 480, h: 900, dpr: 2.6, speed: 'normal', hold: true },
    async prepare(s, op) {
      const r = await s.play(await s.start(op), undefined, at + 1);
      st = r.hist[at].state;
      move = o.shot ? ['shoot', o.shot] : r.log[at].move;
      roll = P.TABLE.roll(st.spots, 0, move[1], { record: true });
      return { replay: r.log.slice(0, at) };
    },
    async setup(c) {
      await c.skip(800);
      const at = await lens(c), B = await c.box('.z-shots-table');
      const drop = roll.drops[0];
      const ys = [st.spots[0], st.spots[roll.first], drop.at].map((p) => at(p).y);
      const h = Math.round(B.width * 1.08);
      const y = Math.max(B.y, Math.min(B.y + B.height - h, (Math.min(...ys) + Math.max(...ys)) / 2 - h / 2));
      c.setClip({ x: B.x, y, width: B.width, height: h });
    },
    async play(c) {
      const at = await lens(c), cue = st.spots[0], { x, y, power } = move[1];
      const a = Math.atan2(y, x), far = Math.min(dist(cue, st.spots[roll.first]), 260);
      const aim = (k: number) => at([cue[0] + Math.cos(a + k) * far, cue[1] + Math.sin(a + k) * far]);
      await exact(c, move);
      await c.rec(0.25);
      const k = o.swing ?? 0.3;
      await drag(c, [aim(k), aim(k / 2), aim(-k / 6), aim(0)], 0.9, { hold: 0.1, end: 0.15 });
      // The power bar lies outside the frame, so only the cue drawing back shows.
      const bar = await c.box('.z-power'), m = c.page.mouse, bx = bar.x + bar.width / 2, by = bar.y + 20;
      await m.move(bx, by); await m.down();
      await c.rec(0.6, (i, n) => m.move(bx, by + (bar.height * 0.72 * power) / 1000 * ((i + 1) / n)));
      await c.rec(0.15);
      c.mark('shot');
      await m.up(); await m.move(1, 1); await c.settle();
      await c.rec((0.12 + roll.drops[0].t) / 1.15);
      c.mark('drop');
      await c.rec(o.after ?? 1.3);
    },
  };
}

export default video({
  hook: 'Clear your solids, then sink the 8 ball',
  caption: 'Eight-ball and nine-ball for two. Sink one of yours and you shoot again.',
  takes: {
    a: shot(32, 6),
    b: shot(14, 11, { shot: { x: -2285, y: -10000, power: 600 }, after: 0.5 }),
    c: shot(36, 17, { after: 1.5 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Drag to aim, then pull back to shoot' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Bank a ball off the cushion' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Sink the 8 to win the game' },
  ],
  find: {
    // Bank shots for solids that stay in one half of the table.
    async banks(s, count = '40') {
      for (let seed = 1; seed <= +count; seed++) {
        const r = await s.play(await s.start({ seed, level: 'medium' }), undefined, 40);
        r.log.forEach((l: any, i: number) => {
          const a = r.hist[i].state;
          if (l.seat !== 0 || a.hand || a.groups[0] !== 'solids' || P.left(a.spots, 'solids') < 2) return;
          const cue = a.spots[0];
          for (const n of P.targets('eight', a.spots, 'solids')) {
            const b = a.spots[n], d = dist(cue, b);
            if (d < 120 || d > 350) continue;
            const base = Math.atan2(b[1] - cue[1], b[0] - cue[0]), w = Math.asin(29 / d);
            for (let k = -12; k <= 12; k++) {
              const an = base + (w * k) / 13, sh = toShot(Math.cos(an), Math.sin(an), 0.6);
              const q = P.TABLE.roll(a.spots, 0, sh, { until: 3 });
              if (q.first !== n || q.drops.length !== 1 || q.drops[0].body !== n) continue;
              const dr = q.drops[0], hs = q.hits.filter((h) => (h.body === n || h.other === n) && h.t < dr.t);
              if (hs.length !== 2 || hs[1].other >= 0 || dr.t - hs[1].t < 0.25 || hs[1].t - hs[0].t < 0.15) continue;
              const full = P.TABLE.roll(a.spots, 0, sh, { record: true });
              const v = P.judge(a, full);
              if (!v.again || v.potted.length !== 1) continue;
              const f = full.track!.frames[Math.floor(hs[1].t * full.track!.rate)], hit = [f[2 * n], f[2 * n + 1]];
              const xs = [cue[0], b[0], hit[0], dr.at[0]];
              if (Math.max(...xs) - Math.min(...xs) < 480 && dist(b, hit) > 150 && dist(hit, dr.at) > 180) {
                console.log(seed, i, JSON.stringify(sh), 'time', full.time.toFixed(1));
                break;
              }
            }
          }
        });
      }
    },
  },
});
