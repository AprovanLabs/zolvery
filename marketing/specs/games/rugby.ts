import { video } from 'kit';
import { game } from 'repo/games/rugby/game';
import { H } from 'repo/games/rugby/pitch';
import { called, highlight, scout, type Highlight } from './shared/team-sports';

/** A try in a seeded match. The camera looks a little up the field. */
const run = (seed: number, at: number, o: Partial<Highlight> = {}) =>
  highlight(game, { seed, at, lead: 3, tail: 1.3, look: (s) => ({ x: s.ball.x + 60, y: s.ball.y }), call: 0.45, ...o });

export default video({
  hook: 'You can only pass the ball backward',
  caption: 'Three-a-side touch rugby. After four tackles the other team gets the ball, and up to six people can play online.',
  takes: {
    a: run(374, 1191, { lead: 2.7, tail: 1.4 }),
    b: run(45, 1186, { lead: 2.6, tail: 1.5 }),
    c: run(114, 494, { lead: 3, tail: 1.4 }),
  },
  parts: [
    { take: 'a', cap: 'Draw a defender in, then pass' },
    { take: 'b', cap: 'Dodge just before the tackle' },
    { take: 'c', cap: 'Win it with a try on your last tackle' },
  ],
  find: {
    // Tries from a chain of passes, a dodge through the middle, or the last tackle.
    tries: (s, count = '400') => scout(s, game, +count, ({ now, steps, when, before }) => {
      if (now.extra) return;
      let from = steps.length - 2;
      while (from > 0 && steps[from - 1].phase === 'play' && steps[from - 1].ball.side === 0 && !steps[from - 1].set) from--;
      const after = (f: (b: any, a: any) => boolean) => when(f).filter((i) => i > from);
      const passes = after((b, a) => b.ball.flight === 'pass' && !a.ball.flight && !b.roll);
      const dodges = after((b, a) => called(b, a, 'beat'));
      const edge = Math.min(now.ball.y, H - now.ball.y), clean = before(from);
      const reach = (i: number) => { const b = steps[i].ball, q = steps[i].p[b.recv]; return { back: b.x - q.x, across: q.y - b.y }; };
      const note = `clean ${clean.toFixed(1)} edge ${Math.round(edge)}`;
      const hits = when((b, a) => b.tackles > a.tackles);
      if (now.tackles === 3) return hits.length === 1 && before(hits[0]) > 2.3 && before(hits[0]) < 2.9 && passes.length >= 2 && steps.slice(0, -1).every((f) => f.phase === 'play' && f.ball.side === 0)
        && { kind: 'last', worth: edge + passes.length * 60, note };
      if (clean < 2.1 || ['over', 'pick', 'clock'].includes(steps[from].call)) return;
      const ways = passes.map(reach);
      if (passes.length >= 3 && ways.reduce((n, w) => n + Math.abs(w.across), 0) > 250)
        return { kind: 'chain', worth: ways.reduce((n, w) => n + Math.abs(w.across) + w.back * 2, 0) + edge * 0.5 + clean * 100, note };
      if (dodges.length === 1 && clean >= 2.6 && passes.length <= 1 && passes.every((i) => i < dodges[0]) && before(dodges[0]) > 1.1 && before(dodges[0]) < 2.2)
        return { kind: 'dodge', worth: edge + clean * 100 + before(dodges[0]) * 50 - passes.length * 80, note };
    }, { back: 3.2 }),
  },
});
