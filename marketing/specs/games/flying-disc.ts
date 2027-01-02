import { video } from 'kit';
import { game } from 'repo/games/flying-disc/game';
import { along, bowFor, flightTime } from 'repo/games/flying-disc/flight';
import { aimOf, inRange, inZone, options, safety, throwFor } from 'repo/games/flying-disc/play';
import { highlight, pad, scout, type Highlight, type Steer } from './shared/jan1-sports-a';

const gap = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y);
const far = (f: number[]) => Math.hypot(f[2] - f[0], f[3] - f[1]);

/** Keeps both ends of the throw under way, or of the next one, in view. */
const look = (s: any, film: any[], i: number) => {
  if (s.phase !== 'play') return s.ball;
  const next = film.slice(i).find((f) => f.ball.flight);
  return next ? { x: (next.air[0] + next.air[2]) / 2, y: s.ball.y } : s.ball;
};

/** Points the aim mark of holder frame `f` at the throw `next` begins. */
const point = (f: any, next: any) => {
  f.lock = next.ball.recv;
  f.free = 0;
  f.off = [0, 0];
  const lead = aimOf(f);
  f.off = [Math.round(next.air[2] - lead.x), Math.round(next.air[3] - lead.y)];
  f.mark = { x: next.air[2], y: next.air[3] };
  if (next.air[4]) f.bend = Math.sign(next.air[4]);
  return f;
};
const aim = (film: any[]) => {
  let next: any = null;
  for (let i = film.length - 1; i >= 0; i--) {
    const f = film[i];
    if (f.ball.flight) next = f;
    else if (next && f.ball.has >= 0 && f.ball.has === next.ball.by) point(f, next);
  }
};
/** How safe the straight way and the curved way of a throw look from frame `f`. */
const ways = (f: any, next: any) => {
  const g = point({ ...f }, next), to = aimOf(g), i = g.ball.has;
  return [0, bowFor(gap(g.p[i], to)) * g.bend].map((bow) => safety(g, 0, throwFor(g, i, to, bow), g.lock));
};

/** How near a defender stands to the middle of the straight line of a throw. */
const blocked = (s: any, f: any) => {
  let near = 999;
  for (let k = 3; k <= 7; k++) {
    const p = along([f[0], f[1], f[2], f[3], 0, 1, 1], k / 10);
    for (const q of s.p.slice(3)) near = Math.min(near, gap(q, p));
  }
  return near;
};

type Style = 'flow' | 'curve' | 'long';

/** Maya's side moves the disc on quickly and favors one kind of throw. */
const style = (kind: Style): Steer => (s, seat, _, input) => {
  if (seat !== 0 || s.phase !== 'play' || s.dead > 0) return input;
  const t = s.seats[0], b = s.ball, p = s.p[t.on];
  if (b.has !== t.on) return input;
  if (b.age > 110) return input;
  if (b.age < 30 || b.age % 6) return pad(s, 0);
  let best: any = null, top = -Infinity;
  const offer = (to: number, at: any, curved: boolean, worth: number) => { if (worth > top) { top = worth; best = { to, at, curved }; } };
  for (const o of options(s, kind === 'curve')) {
    const d = gap(p, o.at), gain = o.at.x - p.x, zone = inZone(0, o.at.x);
    if (gain < 70 || d < 170 || o.safe < (o.curved ? -0.1 : 0.05)) continue;
    if (o.curved) {
      const near = blocked(s, [p.x, p.y, o.at.x, o.at.y]);
      if (d > 210 && near < 70) offer(o.to, o.at, true, o.worth + 500 - near * 4);
    } else if (kind !== 'long' || !zone) offer(o.to, o.at, false, o.worth);
  }
  if (kind === 'long') for (const j of [0, 1, 2]) {
    if (j === t.on) continue;
    const q = s.p[j];
    for (const x of [880, 920, 950]) for (const dy of [-160, -100, -50, 0, 50, 100, 160]) {
      const at = inRange(p, x, q.y + dy), d = gap(p, at);
      if (!inZone(0, at.x - 20) || at.y < 90 || at.y > 490) continue;
      const reach = flightTime(d, false) * 235;
      const run = gap(q, at);
      if (d < 370 || run > reach * 0.95) continue;
      const safe = safety(s, 0, throwFor(s, t.on, at), j);
      if (safe < -0.05) continue;
      offer(j, at, false, 2000 + safe * 800 + d);
    }
  }
  if (!best) return pad(s, 0);
  return pad(s, 0, { x: best.at.x, y: best.at.y, pointing: true, main: !best.curved, alt: best.curved, pick: best.to });
};

const styles = { flow: style('flow'), curve: style('curve'), long: style('long') };
const play = (kind: Style, seed: number, at: number, o: Partial<Highlight> = {}) =>
  highlight(game, { seed, at, lead: 3.2, tail: 1.3, look, ease: 0.5, call: 0.9, steer: styles[kind], dress: aim, ...o });

export default video({
  hook: 'Catch the disc in the end zone to score',
  caption: "You can't run while holding the disc, so your team has to pass it all the way down the field.",
  takes: {
    a: play('flow', 226, 1833, { lead: 3, clock: 120 }),
    b: play('curve', 77, 1179, { clock: 80 }),
    c: play('long', 10, 392, { lead: 3.1, clock: 40 }),
  },
  parts: [
    { take: 'a', cap: 'Lead a teammate with your throw' },
    { take: 'b', from: 0.2, cap: 'Curve your throw around a defender' },
    { take: 'c', cap: 'Throw long for the winning point' },
  ],
  find: {
    // Points from a run of quick throws, a curve around a defender, or a long throw.
    points: (s, kind = 'flow', count = '60') => scout(s, game, +count, ({ now, steps, when, before }) => {
      if (now.extra || steps.slice(0, -1).some((p) => p.phase !== 'play' || p.ball.side !== 0 || p.dead)) return;
      const throws = when((b, a) => !!b.ball.flight && !a.ball.flight);
      if (throws.length < 2 || steps[0].ball.flight || steps[0].call) return;
      const airs = throws.map((i) => steps[i].air), end = airs.at(-1);
      const gain = airs.reduce((n, f) => n + f[2] - f[0], 0), wait = 3.3 - before(throws[0]);
      const worth = gain - wait * 200 + (end[2] - 850) * 2;
      // How many frames before each straight throw would show a red mark.
      const red = () => throws.reduce((n, i) => {
        if (steps[i].air[4]) return n;
        for (let k = i - 1; k >= 6 && steps[k].ball.has === steps[i].ball.by; k -= 3) if (ways(steps[k], steps[i])[0] < -0.04) n += 3;
        return n;
      }, 0);
      if (kind === 'flow' && throws.length >= 3 && now.call === 'goal' && before(throws.at(-1)!) > 0.4 && airs.every((f) => f[2] - f[0] > 90)) return { kind, worth: worth - red() * 20, note: `red ${red()}` };
      if (kind === 'curve') {
        let best = 0, note = '';
        for (const i of throws) {
          const f = steps[i].air, near = blocked(steps[i], f), mid = along(f, 0.5);
          if (!f[4] || far(f) < 240 || near > 55 || mid.y < 30 || mid.y > 550) continue;
          const [straight, curved] = ways(steps[i - 1], steps[i]);
          const w = far(f) * 2 - near * 5 + (straight < -0.04 && curved >= -0.04 ? 400 : 0) + (i === throws.at(-1) ? 250 : 0);
          if (w > best) { best = w; note = `near ${Math.round(near)} ways ${straight.toFixed(2)} ${curved.toFixed(2)}`; }
        }
        if (best) return { kind, worth: worth * 0.5 + best - red() * 10, note };
      }
      if (kind === 'long' && now.call === 'huck') return { kind, worth: worth + far(end) * 2 - red() * 10, note: `red ${red()}` };
    }, { back: 3.3, steer: styles[kind as Style], more: (b, a) => !!b.ball.flight && !a.ball.flight && (b.air[4] ? 'curve' : 'str') + Math.round(far(b.air)) }),
  },
});
