import { video } from 'kit';
import type { SportSpot } from 'zolvery';
import * as V from 'repo/games/volleyball/play';
import { seeded, show, stage, tell, type Act } from './shared/jan1-sports-b';

const { sport, spot, landOf, meter } = V;

/** A rally under way. `at` places each player by distance from the net and across the court. */
function rally(scores: number[], at: number[][], on: [number, number], seed = 3) {
  const s = V.start(V.GOAL, seeded(seed));
  const g = stage(s, V.step, seed);
  g.until((s) => s.phase === 'play');
  s.scores = scores;
  s.clock = 6000;
  at.forEach(([d, y], i) => g.put(i, spot(i < 3 ? 0 : 1, d, y)));
  sport.control(s, 0, on[0]);
  sport.control(s, 1, on[1]);
  const b = s.ball;
  b.has = -1;

  /** Sends the ball over from player `by`. */
  const send = (by: number, to: SportSpot, flight = 'lob', time = 1.1, hard = 0.2) => {
    Object.assign(b, { x: s.p[by].x, y: s.p[by].y, z: 60 });
    sport.loft(s, to.x, to.y, { time, z: 22, from: 60, by, flight, over: { x: V.CX, z: 130 } });
    Object.assign(s, { to: 1 - sport.sideOf(by), n: 0, hard, form: 1, good: true, rally: 2, kind: flight });
    b.recv = s.seats[s.to].on;
  };
  /** Plays the ball cleanly and passes it to `mate`. */
  const pass = (seat: number, mate: number, when = 12) => {
    const n = s.n;
    g.until((s) => s.ball.due <= when);
    if (!seat) g.tap();
    g.tick({ [seat]: { main: true } });
    g.until((s) => s.ball.due <= 1);
    if (!n) g.roll(0);
    s.mate = mate;
    s.chosen = true;
    g.tick();
    if (s.n !== n + 1) throw new Error('missed the pass');
    s.luck = [0, 0.5, 0.9];
  };
  /** Aims during the set, sliding the mark over from `from`, and spikes. */
  const spike = (seat: number, to: SportSpot, from = to, during?: () => Act | undefined) => {
    const other = 1 - seat;
    g.wait(3);
    const a = { ...from };
    for (let i = 0; V.setting(s); i++) {
      const k = Math.min(1, i / 30), e = k * k * (3 - 2 * k);
      a.x = from.x + (to.x - from.x) * e; a.y = from.y + (to.y - from.y) * e;
      const start = !V.swinging(s) && b.due <= 24;
      if (start && !seat) { g.tap(); g.mark('wind'); }
      const act: Act = { at: a, main: start, held: start || (V.swinging(s) && s.swing.rise + 1 < meter.peak) };
      const o = during?.();
      g.tick(o ? { [seat]: act, [other]: o } : { [seat]: act });
    }
    if (s.kind !== 'kill') throw new Error('no spike');
    s.luck = [0, 0.5, 0.9];
    g.mark(seat ? 'theirs' : 'spike');
  };
  const chase = (seat: number) => g.hand(seat, (s) => (s.to === seat && s.ball.flight && !V.passing(s) ? { to: landOf(s) } : null));
  const over = (call: string, tail = 1.3) => {
    g.until((s) => s.phase === 'pause');
    if (s.call !== call || s.last !== 0) throw new Error(`ended ${s.call} for ${s.last}`);
    return g.rest(tail);
  };
  return { s, g, send, pass, spike, chase, over };
}

const scenes = {
  // Receive, set, and spike past the block into open court.
  a() {
    const { g, send, pass, spike, chase, over } = rally([2, 2], [[270, 200], [150, 330], [210, 440], [120, 400], [270, 150], [270, 440]], [0, 5]);
    send(3, spot(0, 300, 250), 'lob', 1.1);
    chase(0);
    g.hand(1, () => ({ to: spot(1, 280, 470) }));
    g.wait(22);
    g.go();
    pass(0, 1);
    g.hand(0);
    pass(0, 2);
    spike(0, spot(1, 300, 310), spot(1, 240, 460));
    g.hand(1, (s) => (s.ball.age > 10 ? { to: landOf(s), k: 0.6 } : null));
    return over('kill');
  },
  // Meet their spike at the net.
  b() {
    const { s, g, send, pass, spike, chase, over } = rally([4, 3], [[120, 330], [240, 170], [250, 430], [260, 400], [140, 360], [200, 200]], [0, 3]);
    send(1, spot(1, 280, 410), 'lob', 1.1);
    chase(1);
    g.wait(30);
    g.go();
    pass(1, 4);
    g.hand(1);
    g.hand(0, () => ({ to: spot(0, 70, 300), k: 0.6 }));
    pass(1, 5);
    g.hand(0, (s) => ({ to: spot(0, 40, landOf(s).y + 12) }));
    s.wall[0] = 0;
    spike(1, spot(0, 300, 260), undefined, () => {
      if (s.swing.rise !== 14) return undefined;
      g.tap();
      return { main: true };
    });
    g.hand(0);
    g.until((s) => s.ball.flight === 'stuff');
    g.roll(0.99, 0.9);
    return over('stuffed');
  },
  // Dive for their spike, then win the match.
  c() {
    const { s, g, send, pass, spike, chase, over } = rally([6, 5], [[250, 350], [150, 230], [220, 440], [250, 250], [140, 280], [190, 420]], [0, 3]);
    send(1, spot(1, 270, 240), 'lob', 1);
    chase(1);
    pass(1, 4);
    g.hand(1);
    g.hand(0, () => ({ to: spot(0, 260, 330), k: 0.5 }));
    pass(1, 5);
    s.wall[0] = 1;
    g.wait(30);
    g.go();
    spike(1, spot(0, 300, 170));
    g.hand(0, (s) => (s.ball.age > 8 ? { to: landOf(s), k: 0.8 } : null));
    g.until((s) => s.ball.due <= 12);
    g.tap();
    g.tick({ 0: { main: true } });
    g.hand(0);
    g.until((s) => s.ball.due <= 1);
    g.roll(0);
    g.tick();
    if (s.call !== 'dig') throw new Error('no dig ' + s.call);
    s.luck = [0, 0.5, 0.9];
    s.mate = 2; s.chosen = true;
    g.hand(1, () => ({ to: spot(1, 260, 480) }));
    pass(0, 2);
    spike(0, spot(1, 280, 130), spot(1, 230, 320));
    return over('kill', 1.5);
  },
};
const films = { a: scenes.a(), b: scenes.b(), c: scenes.c() };

// The court is tall, so trim its ends and let the camera lean toward the ball.
const view = { from: 0.05, to: 'end', crop: [0.03, 0.07, 0.94, 0.86] as [number, number, number, number], aspect: 0.78 };
const lean = (y: number) => ({ at: 0, y, over: 0 });

export default video({
  hook: 'Set up a teammate and spike it over the net',
  caption: 'Three on three volleyball, where blocks stop spikes and soft lobs float over blocks. Up to six can play online.',
  takes: { a: show(films.a), b: show(films.b), c: show(films.c) },
  parts: [
    { take: 'a', ...view, cam: [lean(0.7), { at: 'wind-0.6', y: 0.3, over: 0.6 }], cap: 'Time your spike and aim for open court' },
    { take: 'b', ...view, cam: [lean(0.4)], cap: 'Jump at the net to block their spike' },
    { take: 'c', ...view, cam: [lean(0.7), { at: 'wind-0.6', y: 0.3, over: 0.6 }], cap: 'Dive to keep the winning rally alive' },
  ],
  find: {
    scenes() { for (const [k, f] of Object.entries(films)) tell(k, f); },
  },
});
