import { readFileSync } from 'node:fs';
import { catalog, launch, video, drag, type Cap, type Take } from 'kit';
import { blocked, matchOf, routeProblem, wayTo } from 'repo/games/wrongpond/rules';
import { bends, g, wrongMarks, type Valley } from 'repo/games/wrongpond/valley';

/** A route that follows the true one for a while and then wanders, scoring between lo and hi. */
function wander(v: Valley, lo: number, hi: number, skip = 0) {
  const shut = blocked(wrongMarks(v)), t = v.route;
  const cuts = [...bends(t)].reverse();
  for (const k of cuts) {
    if (k < 3) continue;
    for (let d = 0; d < g.size; d++) {
      const to = (d * 29 + k * 7) % g.size;
      if (t.includes(to)) continue;
      const head = t.slice(0, k + 1), way = wayTo(head, to, shut);
      if (!way || way.length < 3) continue;
      const r = head.concat(way), n = matchOf(t, r);
      if (n >= lo && n <= hi && !routeProblem(r, t[0], shut) && skip-- <= 0) return r;
    }
  }
  return t.slice(0, t.length - 2);
}

const cell = (i: number) => `.wp-map [data-cell="${i}"]`;
const pts = async (c: Cap, r: number[]) => { const out = []; for (const i of r) out.push(await c.mid(cell(i))); return out; };

// The harness seats bots opposite you, and this game has none. Let them sit; they never move.
async function seatOthers() {
  const b: any = await launch();
  if (b.seated) return;
  b.seated = true;
  const g: any = catalog.find((x: any) => x.slug === 'wrongpond');
  const body = readFileSync(g.root + g.rules.replace(/^\/g/, ''), 'utf8').replace('!bot || info().hasBot', 'true');
  const make = b.newContext.bind(b);
  b.newContext = async (o: any) => {
    const ctx = await make(o);
    await ctx.route('**' + g.rules, (r: any) => r.fulfill({ body, contentType: 'text/javascript' }));
    return ctx;
  };
}

/** Plays to round `n` of a valley where `guide` leads. */
function valley(seed0: number, guide: number, n: number, count: number, extra: string, setup: (c: Cap, v: Valley) => Promise<void>, play: (c: Cap, v: Valley) => Promise<void>): Take {
  let v: Valley;
  return {
    open: { count, w: 460, h: 760, room: 700, dpr: 2.3, speed: 'brisk', botDelay: 600000, settings: { mistakes: '3' },
      css: '.z-board{padding:12px!important;box-sizing:border-box}.wp-rounds{display:none!important}' + extra },
    async prepare(s, o) {
      for (let seed = seed0; seed < seed0 + 60; seed++) {
        let m = await s.start({ ...o, seed, shared: true });
        if ((m.state.first + n) % count !== guide) continue;
        const replay: any[] = [];
        for (let k = 0; k < n; k++) {
          const val = m.state.valley;
          for (const seat of [...m.turn]) {
            const move = ['draw', wander(val, 7, 9, seat)];
            m = await s.move(m, move, seat); replay.push({ seat, move });
          }
        }
        v = m.state.valley;
        if (v.route.length < 14 || v.route.length > 20) continue;
        if (routeProblem(v.route, v.route[0], blocked(wrongMarks(v)))) continue;
        await seatOthers();
        return { seed, replay };
      }
      throw new Error('no valley');
    },
    async setup(c) {
      await c.skip(800, 100);
      await setup(c, v);
    },
    play: (c) => play(c, v),
  };
}

async function predraw(c: Cap, r: number[]) {
  const p = await pts(c, r), m = c.page.mouse;
  await m.move(p[0].x, p[0].y); await m.down();
  for (const q of p.slice(1)) { await m.move(q.x, q.y); await c.skip(50); }
  await m.up(); await m.move(1, 1); await c.skip(400, 100);
}
async function legs(c: Cap, r: number[], each: number, pause = 0.25) {
  const cuts = [0, ...bends(r), r.length - 1];
  for (let k = 1; k < cuts.length; k++) {
    const leg = r.slice(cuts[k - 1], cuts[k] + 1);
    await drag(c, await pts(c, leg), each * (leg.length - 1), { hold: 0.05 });
    await c.rec(pause);
  }
}
const hide = '.z-heading>p:not(:has(.wp-key)){display:none!important}';

export default video({
  hook: "Your friend's map has landmarks wrong",
  caption: 'Talk friends along a secret route out loud. Their map has a few landmarks wrong. For 2 to 6 players.',
  takes: {
    a: valley(1, 1, 1, 2, hide, async (c, v) => {
      await predraw(c, v.route.slice(0, 4));
      await c.around(['.z-heading', '.wp-map'], 10);
    }, async (c, v) => {
      await c.rec(0.4);
      const r = v.route.slice(3);
      await legs(c, r, 3.0 / r.length, 0.2);
      await c.rec(0.8);
    }),
    b: valley(20, 1, 1, 2, hide + '.wp-side button.z-button,.wp-play:not(:has(.wp-key)) .wp-side{display:none!important}.z-controls{min-height:0!important;height:auto!important}', async (c, v) => {
      const r = wander(v, 4, 6);
      await predraw(c, r.slice(0, r.length - 2));
      const b = await c.bounds(['.z-heading', '.wp-map'], 10);
      c.setClip({ ...b, height: b.height + 62 });
    }, async (c, v) => {
      const r = wander(v, 4, 6);
      await c.rec(0.3);
      await drag(c, await pts(c, r.slice(r.length - 3)), 0.7, { hold: 0.05 });
      await c.rec(0.3);
      await c.move(['draw', r]);
      c.mark('shown');
      await c.rec(2.9);
    }),
    c: valley(40, 1, 2, 2, hide + '.wp-side{display:none!important}', async (c, v) => {
      await predraw(c, v.route.slice(0, v.route.length - 5));
      const b = await c.bounds(['.z-heading', '.wp-map'], 10);
      c.setClip({ ...b, height: b.height + 44 });
    }, async (c, v) => {
      await c.rec(0.4);
      await drag(c, await pts(c, v.route.slice(v.route.length - 6)), 1.4, { hold: 0.05 });
      await c.rec(0.4);
      await c.move(['draw', v.route]);
      c.mark('shown');
      await c.rec(2.8);
    }),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Draw the route your friend describes' },
    { take: 'b', from: 0.5, to: 'end', cap: 'Some landmarks are moved or missing' },
    { take: 'c', from: 0.2, to: 'end', cap: 'A perfect match scores 10' },
  ],
});
