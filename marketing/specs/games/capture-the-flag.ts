import { video } from 'kit';
import { game } from 'repo/games/capture-the-flag/game';
import { atBase, land, prize } from 'repo/games/capture-the-flag/play';
import { called, highlight, scout, type Highlight } from './shared/team-sports';

/** Follows the flag Maya's side is after, and before that whoever is about to free a teammate or grab it. */
const look = (s: any, film: any[], i: number) => {
  const f = prize(s, 0);
  if (!atBase(f)) return { x: f.x - 40, y: f.y };
  const next = film.slice(i).find((g) => (g.call === 'free' || g.call === 'grab') && g.last === 0 && g.who >= 0);
  const me = s.p[next ? next.who : s.seats[0].on];
  return { x: me.x + (f.x - me.x) * 0.4, y: me.y };
};
const raid = (seed: number, at: number, o: Partial<Highlight> = {}) => highlight(game, { seed, at, lead: 3.2, tail: 1.3, look, call: 0.22, ...o });

export default video({
  hook: 'Steal their flag and run it back home',
  caption: 'Three on three capture the flag on a new field every game. Touch an intruder on your half to freeze them.',
  takes: {
    a: raid(768, 852, { lead: 2.7 }),
    b: raid(34, 1141, { lead: 3.6 }),
    c: raid(180, 1820, { lead: 3.3, tail: 1.1 }),
  },
  parts: [
    { take: 'a', cap: 'Speed up on the path with arrows' },
    { take: 'b', cap: 'Touch a frozen teammate to free them' },
    { take: 'c', seg: [[0, 'hit-0.6', 1.15], ['hit-0.6', 'hit+0.1', 0.75], ['hit+0.1', 'end', 1.15]], cap: 'Toss the flag over the pond to score' },
  ],
  find: {
    // Captures after a clean run, a rescue, or a long toss home, favoring those that use the terrain.
    raids: (s, count = '150') => scout(s, game, +count, ({ at, now, steps, when, before }) => {
      const past = steps.slice(0, -1), map = land(now);
      if (at < 600 || now.extra || past.some((p) => p.phase !== 'play' || !atBase(p.ball))) return;
      const grab = when((b, a) => called(b, a, 'grab'))[0];
      if (grab === undefined || before(grab) > 3.1) return;
      const frozen = when((b, a) => b.kit.ice.slice(0, 3).some((n: number, k: number) => n > a.kit.ice[k]));
      const who = steps[grab].who, on = (i: number) => steps[i].seats[0].on;
      const tosses = when((b, a) => !!prize(b, 0).flight && !prize(a, 0).flight);
      const jukes = when((b, a) => called(b, a, 'juke') && b.who === prize(b, 0).has).filter((i) => i > grab);
      const frees = when((b, a) => called(b, a, 'free'));
      const iced = steps[0].kit.ice.filter((n: number) => n).length;
      const edge = Math.min(prize(now, 0).y, 660 - prize(now, 0).y);
      const steered = past.slice(0, grab).every((p) => p.seats[0].on === who);
      const toss = (i: number) => {
        const f = prize(steps[i], 0), q = steps[i].p[f.recv], len = Math.hypot(q.x - f.x, q.y - f.y);
        // How much of the flight is above an obstacle.
        const above = Array.from({ length: 40 }, (_, k) => (k + 0.5) / 40).filter((u) => map.room(f.x + (q.x - f.x) * u, f.y + (q.y - f.y) * u) < 0).length;
        return { len, home: f.x - q.x, over: (len * above) / 40 };
      };
      // Seconds the carrier spends on a fast path.
      const fast = steps.slice(grab).filter((f) => map.under(prize(f, 0).x, prize(f, 0).y)?.kind === 'track').length / game.realtime.rate;
      if (frees.length === 1 && tosses.length <= 1) {
        const i = frees[0], f = steps[i], saved = f.who;
        if (frozen.some((k) => k > i - 50) || i > grab || before(i) > 3.8 || before(i) - before(grab) < 0.4 || steps[i - 1].kit.ice[saved] < 60) return;
        const mine = on(i) !== saved && Math.hypot(f.p[on(i)].x - f.p[saved].x, f.p[on(i)].y - f.p[saved].y) < 70;
        // How far the rescuer ran to get there, and how far the rescue is from the end of the field.
        const ran = Math.hypot(steps[i - 30].p[on(i)].x - f.p[on(i)].x, steps[i - 30].p[on(i)].y - f.p[on(i)].y), room = 1160 - f.p[saved].x;
        if (!mine || room < 130) return;
        return { kind: 'rescue', worth: (saved === who ? 150 : 0) + (on(i) === who ? 150 : 0) + edge * 0.3 + ran * 2 + Math.min(room, 300) - tosses.length * 100, note: `${map.style} ran ${Math.round(ran)} room ${Math.round(room)} saved-grabs ${saved === who}` };
      }
      if (!steered || frees.length || frozen.length) return;
      if (!tosses.length && jukes.length && before(jukes[0]) > 0.6 && before(grab) - before(jukes[0]) > 0.4)
        return { kind: 'run', worth: edge * 0.5 - iced * 100 + before(grab) * 50 + jukes.length * 50, note: `${map.style} iced ${iced}` };
      if (!tosses.length && fast > 0.4)
        return { kind: 'path', worth: edge * 0.5 - iced * 100 + fast * 300, note: `${map.style} iced ${iced} path ${fast.toFixed(1)}s` };
      if (now.call === 'toss' && tosses.length === 1) {
        const t = toss(tosses[0]);
        if (t.len > 200) return { kind: t.over > 40 ? 'over' : 'toss', worth: t.len + t.home - iced * 80 + t.over * 2, note: `${map.style} len ${Math.round(t.len)} home ${Math.round(t.home)} over ${Math.round(t.over)}` };
      }
    }, { back: 4.4, more: (b, a) => !!prize(b, 0).flight && !prize(a, 0).flight && 'toss' }),
  },
});
