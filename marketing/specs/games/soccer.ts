import { video } from 'kit';
import { game } from 'repo/games/soccer/game';
import { inBox, isShot, MID, sport, toGoal } from 'repo/games/soccer/pitch';
import { called, highlight, pad, scout, type Highlight, type Steer } from './shared/jan1-sports-a';

const gap = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y);

/** Maya's side passes forward on the move, then shoots from range or crosses for a volley. */
const style = (kind: 'build' | 'cross'): Steer => (s, seat, _, input) => {
  if (seat !== 0 || s.phase !== 'play') return input;
  const t = s.seats[0], b = s.ball, p = s.p[t.on], m = s.kit.meters[0];
  if (b.flight === 'pass' && b.recv === t.on) return pad(s, 0, { main: kind === 'cross' && b.span > 0 && b.age === 3 && inBox(0, p) });
  if (b.has !== t.on || s.kit.hold.left < 240) return input;
  if (m.rise > 0) return pad(s, 0, { held: sport.meter!.holds(m, 0, 0) });
  const far = toGoal(0, p), wide = Math.abs(p.y - MID);
  const go = (x: number, y: number) => { const d = Math.hypot(x - p.x, y - p.y) || 1; return pad(s, 0, { x: (x - p.x) / d, y: (y - p.y) / d }); };
  const shoot = () => pad(s, 0, { held: true, main: true });
  const mates = [0, 1, 2].filter((j) => j !== t.on);
  const wing = p.y < MID ? 1 : -1;
  if (kind === 'cross') {
    const open = mates.find((j) => inBox(0, s.p[j]) && Math.abs(s.p[j].y - p.y) > 170 && toGoal(0, s.p[j]) > 150 && Math.abs(s.p[j].y - MID) < 110);
    if (wide > 140 && open !== undefined && b.age > 12) return pad(s, 0, { pick: open });
    if (p.x > 620 && wide > 110) return p.x > 900 && b.age > 100 ? shoot() : go(900, MID - wing * 200);
    if (p.x > 560) {
      const out = mates.find((j) => Math.abs(s.p[j].y - MID) > 130 && s.p[j].x > p.x - 40 && sport.lane(s, 0, p, s.p[j]) > 40);
      if (out !== undefined && b.age > 18) return pad(s, 0, { pick: out });
      return b.age > 150 ? shoot() : go(820, MID - wing * 210);
    }
  } else if (far < 320 && b.age > 14 && (sport.quick(s) || far < 260)) return shoot();
  if (b.age > 20 && b.age % 4 === 0) {
    const next = mates.filter((j) => s.p[j].x > p.x + 20 && gap(p, s.p[j]) > 130 && gap(p, s.p[j]) < 400 && sport.lane(s, 0, p, s.p[j]) > 45)
      .sort((i, j) => s.p[j].x - s.p[i].x)[0];
    if (next !== undefined) return pad(s, 0, { pick: next });
  }
  return far < 200 ? shoot() : go(850, MID + (p.y - MID) * 0.6);
};
const styles: Record<string, Steer | undefined> = { build: style('build'), cross: style('cross'), rebound: undefined };

/** A goal in a seeded match. The camera leans toward the goal Maya attacks. */
const goal = (kind: string, seed: number, at: number, o: Partial<Highlight> = {}) =>
  highlight(game, { seed, at, lead: 3.2, tail: 1.2, look: (s) => ({ x: s.ball.x + 120, y: s.ball.y }), call: 0.62, steer: styles[kind], ...o });

export default video({
  hook: 'Send in a cross and volley it into the net',
  caption: 'Three on three soccer on a walled pitch, so the ball stays in play. Up to six people can play online.',
  takes: {
    a: goal('build', 88, 733),
    b: goal('rebound', 148, 1573, { lead: 3 }),
    c: goal('cross', 53, 758, { lead: 2.9 }),
  },
  parts: [
    { take: 'a', from: 0.3, cap: 'Pass up the field and shoot for goal' },
    { take: 'b', cap: 'Chase the rebound after a save' },
    { take: 'c', seg: [[0, 'hit-0.8', 1.15], ['hit-0.8', 'hit+0.1', 0.7], ['hit+0.1', 'end', 1.15]], cap: 'Win the game with a volley' },
  ],
  find: {
    // Goals after a passing move, a rebound off the keeper, or a cross from the wing.
    goals: (s, kind = 'build', count = '80') => scout(s, game, +count, ({ now, steps, when, before }) => {
      if (now.extra || steps.slice(0, -1).some((p) => p.phase !== 'play')) return;
      const passes = when((b, a) => b.ball.flight === 'pass' && a.ball.flight !== 'pass' && b.ball.side === 0);
      const shots = when((b, a) => isShot(b) && !isShot(a) && b.ball.side === 0);
      const saves = when((b, a) => called(b, a, 'save', 1));
      const last = shots.at(-1);
      if (last === undefined) return;
      const far = toGoal(0, steps[last - 1].ball), low = Math.min(...steps.map((p) => p.ball.x));
      const span = (i: number) => { const b = steps[i].ball, q = steps[i].p[b.recv]; return { dx: q.x - b.x, dy: Math.abs(q.y - b.y), wide: Math.abs(b.y - MID) }; };
      const note = `far ${Math.round(far)} low ${Math.round(low)}`;
      if (kind === 'rebound') return saves.length === 1 && shots.length === 2 && now.call !== 'goal' && before(saves[0]) > 1 && before(saves[0]) < 2.6 && far > 130
        && !when((b, a) => called(b, a, 'trip')).length
        && { kind, worth: far + toGoal(0, steps[shots[0] - 1].ball) + (now.call === 'volley' ? 100 : 0), note };
      if (saves.length || shots.length > 1 || steps.some((p) => p.ball.side !== 0) || steps[0].call) return;
      const feed = passes.at(-1);
      if (feed === undefined) return;
      const f = span(feed);
      if (kind === 'cross' && now.call === 'volley' && steps[feed].ball.span > 0 && f.wide > 130 && f.dy > 150)
        return { kind, worth: far * 2 + f.dy + Math.min(low, 500) * 0.5 + passes.length * 60, note: `${note} across ${Math.round(f.dy)}` };
      if (kind === 'build' && now.call === 'quick' && passes.length >= 2 && before(passes[0]) < 3.2 && passes.every((i) => span(i).dx > -30))
        return { kind, worth: far + passes.reduce((n, i) => n + Math.hypot(span(i).dx, span(i).dy) * 0.5, 0) + Math.min(low, 450), note };
    }, { back: 3.3, steer: styles[kind], more: (b, a) => b.ball.flight === 'pass' && !a.ball.flight && b.ball.span > 0 && 'air' }),
  },
});
