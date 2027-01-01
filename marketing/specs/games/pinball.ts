import { video, type Take, type Cap } from 'kit';
import * as P from 'repo/games/pinball/play';
import { pilot } from 'repo/games/pinball/pilot';
import { touch } from 'repo/games/pinball/flipper';
import { FLIPPERS, MID, R, tableOf } from 'repo/games/pinball/table';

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

const copy = (s: P.State): P.State => ({ ...structuredClone({ ...s, plan: null }), plan: s.plan });

type Shot = { seed: number; kind: 'bumpers' | 'prize' | 'set'; score: number; mult: number; steps: number; nth?: number };

/** Tries drops onto a flipper until one gives the wanted result. */
function rehearse(start: P.State, o: Shot) {
  const table = tableOf(start.plan), nb = table.bumpers.length;
  let seen = 0;
  for (let n = 1; n < 4000; n++) {
    const r = chance(n * 7 + o.score);
    const s = copy(start);
    const side = r.int(0, 1), x = 130 + r.next() * 60;
    Object.assign(s, { mode: 'live', age: 600, t: 1500 + (o.score % 900), save: false, score: o.score, mult: o.mult, balls: o.kind === 'set' ? 1 : 3 });
    s.ball = { x: side ? 400 - x : x, y: 300 + r.next() * 60, vx: (side ? -1 : 1) * (r.next() * 80 - 60), vy: 50 + r.next() * 200 };
    s.anchor = [s.ball.x, s.ball.y];
    const spot = 0.2 + r.next() * 0.7, gap = 4 + r.next() * 30;
    s.lit = s.lit.map(() => 0);
    s.prize = o.kind === 'bumpers' ? s.prize : -1;
    const film: P.State[] = [copy(s)], flips: [number, number][] = [];
    let hit = -1, target = -1, bumps = 0;
    for (let k = 1; k <= o.steps; k++) {
      let input: number | null = null;
      const b = s.ball, i = b.x < MID ? 0 : 1;
      if (!flips.length) {
        const t = touch(FLIPPERS[i], 0, b.x, b.y, R);
        if (b.y > 470 && t.gap < gap && t.along > spot) input = i ? P.TAP_RIGHT : P.TAP_LEFT;
      } else input = pilot(s);
      if (input) flips.push([k, input === P.TAP_RIGHT ? 1 : 0]);
      const was = s.hits.slice();
      P.step(s, input ? [input] : [], r);
      if (s.mode !== 'live' || (!flips.length && k > 70)) break;
      if (flips.length) {
        for (let j = 0; j < nb; j++) if (s.hits[j] !== was[j]) bumps++;
        if (hit < 0) for (let j = 0; j < 5; j++) if (s.hits[nb + j] !== was[nb + j] && s.lit[j]) { hit = k; target = j; break; }
      }
      film.push(copy(s));
      if (o.kind !== 'bumpers' && hit < 0 && k > 160) break;
    }
    if (film.length <= o.steps || !flips.length || flips[0][0] < 35) continue;
    if (o.kind === 'bumpers' ? bumps < 6 || hit >= 0 : (o.kind === 'set' && hit < 90) || hit < 0 || hit - flips[0][0] > 90 || hit < 60 || (flips[1] && flips[1][0] < hit) || hit > o.steps - 90) continue;
    if (seen++ < (o.nth ?? 0)) continue;
    if (o.kind === 'bumpers') return { film, flips, hit: flips[0][0] };
    // Play the same drop again with that target made the one that counts.
    const q = chance(n * 7 + o.score);
    for (let j = 0; j < 7; j++) q.next();
    const again = copy(film[0]);
    if (o.kind === 'prize') { again.prize = target; again.turn = again.order.indexOf(target); again.lit = again.lit.map((_, j) => (j === (target + 2) % 5 ? 1 : 0)); }
    else { again.lit = again.lit.map((_, j) => (j === target ? 0 : 1)); again.prize = (target + 1) % 5; again.turn = again.order.indexOf(again.prize); }
    const out = [copy(again)];
    for (let k = 1; k <= o.steps; k++) {
      const f = flips.find(([at]) => at === k);
      P.step(again, f ? [f[1] ? P.TAP_RIGHT : P.TAP_LEFT] : [], q);
      out.push(copy(again));
    }
    return { film: out, flips, hit };
  }
  throw new Error('no shot for ' + o.kind);
}

function shot(o: Shot): Take {
  let take: ReturnType<typeof rehearse>;
  return {
    open: { seed: o.seed, w: 440, h: 820, dpr: 2.4 },
    crop: ['.pin-stats', '.pin-stage'], pad: 6,
    async setup(c) {
      await c.freeze();
      await reach(c);
      take = rehearse(await c.state(), o);
      const film = take.film.map(({ plan, ...rest }) => rest);
      await c.fev((film: any[]) => {
        const w = window as any, r = w.run;
        w.at = 0; w.go = false;
        r.tick();
        r.input = () => true;
        Object.assign(r.state, structuredClone(film[0]));
        r.tick = () => {
          if (w.go && w.at < film.length - 1) w.at++;
          Object.assign(r.state, structuredClone(film[w.at]));
          return true;
        };
      }, film);
      await c.fev(() => dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' })));
      await c.skip(200);
    },
    async play(c) {
      const B = await c.box('.z-arena-svg');
      await c.fev(() => { (window as any).go = true; });
      let done = 0, marked = false;
      await c.rec(o.steps / 60, async () => {
        const at = await c.fev(() => (window as any).at);
        while (done < take.flips.length && take.flips[done][0] <= at + 2) {
          const side = take.flips[done++][1];
          c.tap(B.x + B.width * (side ? 0.85 : 0.15), B.y + B.height * 0.92);
        }
        if (!marked && at >= take.hit) { marked = true; c.mark('hit'); }
      });
    },
  };
}

const shots: Record<string, Shot> = {
  a: { seed: 5, kind: 'bumpers', score: 1200, mult: 1, steps: 250 },
  b: { seed: 7, kind: 'prize', score: 3400, mult: 1, steps: 240 },
  c: { seed: 9, kind: 'set', score: 7200, mult: 1, steps: 240 },
};
const view = { from: 0.1, to: 'end' };

export default video({
  hook: 'A new pinball table every game',
  caption: 'Three balls to reach 10,000 points. In the daily challenge everyone plays the same table.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', ...view, cap: 'Flip the ball up into the bumpers' },
    { take: 'b', ...view, cap: 'Hit the starred target for 1,500' },
    { take: 'c', from: 0.1, to: 'hit+1.6', cap: 'Light all five targets to pass 10,000' },
  ],
  find: {
    async shots(s, seed?: string) {
      for (const [k, o] of Object.entries(shots)) {
        const m = await s.start({ seed: seed ? +seed : o.seed });
        const { film, flips, hit } = rehearse(m.state, o), end = film[film.length - 1];
        console.log(k, 'hit', hit, 'flips', flips.map((f) => f[0]).join(','), 'score', end.score, end.news, end.newsAt - film[0].t, end.mode);
      }
    },
  },
});
