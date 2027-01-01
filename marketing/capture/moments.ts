// Ready-made takes for single-game videos. They find a moment in a match and film it.
import type { Cap } from './lib';
import type { Take } from './spec';

type Match = { r: { match: any; log: { seat: number; move: any }[]; hist: any[] }; i: number };

export type Moment = Pick<Take, 'crop' | 'pad' | 'setup'> & {
  /** Options for the harness: seed, settings, level, count, w, h, css... */
  open?: Record<string, any>;
  /** Tries seeds from `open.seed` up until the first seat wins. */
  win?: boolean;
  /** Most moves to pre-play. */
  max?: number;
  /** Overrides the bot while pre-playing: (match, seat, i) => move or nothing. */
  choose?: (m: any, seat: number, i: number) => any;
  /**
   * Where filming starts: a move number (negative counts from the end, stopping at the first), a share like '40%'
   * moved back to your own turn, or a function that returns a move number or -1 to try the next seed.
   */
  at?: number | string | ((r: Match['r']) => number);
  /** Moves to film. Each is marked m0, m1, ... */
  n?: number;
  /** Seconds after each move. */
  gap?: number | ((k: number) => number);
  /** Seconds before the first move and after the last. */
  lead?: number;
  tail?: number;
  /** Selector or locator for a touch mark before each of your moves. */
  tap?: (move: any, before: any, after: any, c: Cap) => any;
  /** A sound added to each of your moves, for quiet games. */
  cue?: string;
  /** Runs before each of your moves and after every move. */
  before?: (c: Cap, k: number, m: Match) => any;
  after?: (c: Cap, k: number, m: Match) => any;
};

/** Pre-plays a turn-based match with bots, then films `n` moves from a chosen moment. */
export function moment(o: Moment): Take {
  const { n = 6, gap = 0.9, lead = 0.4, tail = 0.8, max = 400 } = o;
  const M: Match = { r: null as any, i: 0 };
  const place = (r: Match['r']) => {
    const L = r.log.length;
    if (typeof o.at === 'function') return o.at(r);
    if (!L) throw new Error('the bot made no moves');
    if (typeof o.at !== 'string') return (o.at ?? 0) < 0 ? Math.max(0, L + o.at!) : (o.at ?? 0);
    let i = Math.floor((parseFloat(o.at) / 100) * L);
    while (i > 0 && r.log[i]?.seat !== 0) i--;
    return i;
  };
  return {
    open: { seed: 1, level: 'easy', speed: 'normal', ...o.open },
    crop: o.crop, pad: o.pad,
    async prepare(s, open) {
      const first = open.seed;
      const tries = o.win || typeof o.at === 'function' ? 40 : 1;
      for (let seed = first; seed < first + tries; seed++) {
        const r = await s.play(await s.start({ ...open, seed }), undefined, max, o.choose);
        if (o.win && !r.match.result?.winners?.includes(0)) continue;
        const i = place(r);
        if (i < 0 || i >= r.log.length) continue;
        Object.assign(M, { r, i });
        if (seed !== first) console.log(`moment: seed ${seed}, move ${i} of ${r.log.length}`);
        return { seed, replay: r.log.slice(0, i), hold: true };
      }
      throw new Error(tries > 1 ? 'no seed in 40 has that moment. Raise `max` if matches run long.' : `the match is shorter than ${o.at} moves`);
    },
    async setup(c) { await c.skip(1000); await o.setup?.(c); },
    async play(c) {
      await c.rec(lead);
      for (let k = 0; k < n && M.i + k < M.r.log.length; k++) {
        const j = M.i + k, { seat, move } = M.r.log[j];
        if (seat === 0) {
          const t = o.tap?.(move, M.r.hist[j].state, M.r.hist[j + 1].state, c);
          if (t) {
            const l = (typeof t === 'string' ? c.loc(t) : t).first();
            if (await l.count()) { const p = await c.mid(l); c.tap(p.x, p.y); }
          }
          await o.before?.(c, k, M);
          c.mark('m' + k);
          if (o.cue) c.cue(o.cue, 0.75);
          await c.move(move);
        } else {
          c.mark('m' + k);
          await c.bot(move);
        }
        await o.after?.(c, k, M);
        await c.rec(typeof gap === 'number' ? gap : gap(k));
      }
      await c.rec(tail);
    },
  };
}

export type Score = Pick<Take, 'crop' | 'pad' | 'setup'> & {
  open?: Record<string, any>;
  /** Passed to the harness: min, call, gain, skip, within. */
  seek?: Record<string, any>;
  /** Seconds filmed before and after the score, which is marked `score`. */
  lead?: number;
  tail?: number;
};

/** Films a real-time game up to and just past a point the first seat scores. */
export function score(o: Score = {}): Take {
  const { lead = 2.8, tail = 1.3 } = o;
  let found: any;
  return {
    open: { w: 480, h: 860, autopilot: 'hard', level: 'easy', ...o.open, seek: { lead, min: 8, ...o.seek } },
    crop: o.crop, pad: o.pad,
    async setup(c) {
      found = await c.ev(() => (window as any).cap.found);
      await c.click(c.btn(/^Start/).first(), { mark: false });
      await c.until(() => c.loc('.z-arena[data-live]').count());
      if (!o.crop && (await c.loc('.z-arena-svg').count())) await c.fit('.z-arena-svg', 6);
      await o.setup?.(c);
    },
    async play(c) { await c.rec(found.lead); c.mark('score'); await c.rec(tail); },
  };
}
