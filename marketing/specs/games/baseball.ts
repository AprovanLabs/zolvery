import { video } from 'kit';
import * as B from 'repo/games/baseball/play';
import { seeded, show, stage, tell } from './shared/jan1-sports-b';

const { sport, meter } = B;

/** One pitch in the middle of a game. `on` lists the bases with runners. */
function pitch(o: { n: number; side?: number; scores: number[]; on?: number[]; outs?: number; strikes?: number }) {
  const s = B.start(B.INNINGS, seeded(4));
  const g = stage(s, B.step, 4);
  const side = o.side ?? 0;
  Object.assign(s.inn, { n: o.n, half: side, side, outs: o.outs ?? 0 });
  s.scores = o.scores;
  s.t = 3000;
  s.bs = side; s.ps = 1 - side; s.bat = side * 5;
  s.strikes = o.strikes ?? 0;
  s.legs = (o.on ?? []).map((d, k) => ({ i: side * 5 + 1 + k, d, to: d, from: d, f: 0, by: side, w: 0 }));
  // Let the game line everyone up.
  sport.clock.pause(s, '', -1, 0.05);
  s.after = 0;
  g.until((s) => s.phase === 'play');
  const b = s.ball;
  const wind = (aim = 0, seen = false) => {
    s.aim = aim;
    if (seen) { g.go(); g.tap(); }
    g.tick({ [s.ps]: { main: true, held: true } });
    while (s.st === 'set') g.tick({ [s.ps]: { held: s.m.rise + 1 < meter.peak } });
    if (seen) s.m.rel = 2;
    else g.go();
    g.until((s) => s.st === 'pitch');
  };
  /** Swings on time. `turn` runs from -1 at the left line to 1 at the right, `kind` and `far` shape the flight. */
  const swing = (turn: number, kind: 'ground' | 'line' | 'fly', far: number) => {
    g.until((s) => s.k + 1 >= s.due);
    if (!s.bs) g.tap(B.PLATE);
    g.roll(0.5 + (turn - s.at * 0.2) / 1.4, { ground: 0.1, line: 0.5, fly: 0.99 }[kind], far, 0.5, 0.95, 0.9);
    g.tick({ [s.bs]: { main: true } });
    if (s.st !== 'live' || b.flight !== kind) throw new Error('no hit: ' + b.flight);
    g.mark('hit');
  };
  const run = () => { if (!s.bs) g.tap(); g.tick({ [s.bs]: { main: true } }); };
  const toss = (n: number) => {
    if (!s.ps) g.tap(B.BASES[n]);
    g.tick({ [s.ps]: { pick: B.PICK_BASE + n } });
  };
  const over = (call: string, tail = 1.2) => {
    g.until((s) => s.phase === 'pause');
    if (s.call !== call) throw new Error(`ended ${s.call} ${s.scores}`);
    return g.rest(tail);
  };
  return { s, g, b, wind, swing, run, toss, over };
}

const scenes = {
  // A line drive into the gap brings a runner home from second.
  a() {
    const { s, g, b, wind, swing, run, toss } = pitch({ n: 1, scores: [1, 0], on: [2] });
    wind();
    swing(0, 'line', 0.8);
    g.until((s) => s.legs[0].d > 2.5);
    run();
    g.until((s) => b.has >= 0);
    g.wait(4);
    toss(4);
    g.until((s) => s.runs > 0 || s.phase === 'pause');
    if (s.runs !== 1) throw new Error('no run');
    s.show = 150;
    return g.rest(1.4);
  },
  // Pitch, field a grounder, and turn a double play.
  b() {
    const { s, g, b, wind, swing, toss, over } = pitch({ n: 2, side: 1, scores: [2, 1], on: [1] });
    wind(0, true);
    swing(-0.7, 'ground', 0.3);
    g.wait(6);
    g.tap(s.p[s.ch]);
    g.tick({ 0: { pick: s.ch } });
    g.hand(0, (s) => (B.loose(s) ? { to: B.meet(s, s.p[s.seats[0].on]) } : null));
    g.until((s) => b.has >= 0);
    g.wait(14);
    toss(2);
    g.until((s) => s.made > 0);
    g.wait(8);
    toss(1);
    g.until((s) => s.made > 1);
    return over('double2', 1.4);
  },
  // A two-run homer in the last inning.
  c() {
    const { g, wind, swing, over } = pitch({ n: 3, scores: [3, 4], on: [1], outs: 1, strikes: 1 });
    wind(0.2);
    swing(0.7, 'fly', 0.9);
    g.until((s) => s.st === 'trot');
    return over('homer', 1);
  },
};
const films = { a: scenes.a(), b: scenes.b(), c: scenes.c() };
// Prompts and readouts are too small or busy to read here.
const look = { hide: ['Let go in the green', 'Run for the next base', 'Switch to chase the ball'], open: { css: '[data-timer],[data-inning]{display:none}' } };
const view = { from: 0.05, to: 'end', crop: [0.01, 0, 0.98, 0.9] as [number, number, number, number] };
// Start close on the pitch and pull back as the ball flies.
const pull = [{ at: 0, z: 1.3, y: 0.6, over: 0 }, { at: 'hit-0.2', z: 1, y: 0.5, over: 0.5 }];

export default video({
  hook: 'Swing as the pitch crosses the plate',
  caption: 'A quick game of baseball with two strikes and two outs. Up to six people can play online.',
  takes: { a: show(films.a, look), b: show(films.b, look), c: show(films.c, look) },
  parts: [
    { take: 'a', ...view, cam: pull, cap: 'A hit into the gap scores from second' },
    { take: 'b', ...view, cam: [{ at: 0, z: 1.3, x: 0.52, y: 0.6, over: 0 }], cap: 'Turn a double play on defense' },
    { take: 'c', ...view, cam: pull, cap: 'Take the lead with a two-run homer' },
  ],
  find: {
    scenes() { for (const [k, f] of Object.entries(films)) tell(k, f); },
  },
});
