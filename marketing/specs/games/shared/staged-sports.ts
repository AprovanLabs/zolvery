// Shared by the volleyball, dodgeball, baseball, and Whirlabout videos: plays a staged moment offline
// with the game's own rules, then shows it through the live view.
import type { Take } from 'kit';
import { toPad, type FreeState, type PadInput, type Random, type SportState, type SportSpot } from 'zolvery';
import { chance } from './sports';

/** What one seat does in a step. `to` walks toward a spot, `at` points at one. */
export type Act = {
  x?: number; y?: number; to?: SportSpot; k?: number; at?: SportSpot;
  main?: boolean; held?: boolean; alt?: boolean; pick?: number;
};
type Hand<S> = (s: S, seat: number) => Act | PadInput | undefined | null | false;

/** A team sport or a free-for-all. */
type Field = SportState | FreeState;

export type Film<S> = { frames: S[]; marks: Record<string, number>; taps: { f: number; at: SportSpot }[] };

export function seeded(seed: number): Random {
  const r = chance(seed);
  return { ...r, die: (n = 6) => r.int(1, n), shuffle: (l: any[]) => l.slice() };
}

/** A staged moment in progress. */
export function stage<S extends Field>(s: S, step: (s: S, inputs: readonly unknown[], r: Random) => void, seed = 1) {
  const base = seeded(seed), rolls: number[] = [];
  const random: Random = { ...base, next: () => rolls.shift() ?? base.next() };
  const hands: Hand<S>[] = [];
  const film: Film<S> = { frames: [], marks: {}, taps: [] };
  let rolling = false;
  const pad = (seat: number, a: Act | PadInput | undefined | null | false) => {
    if (Array.isArray(a)) return a;
    const o = (a || {}) as Act, t = s.seats[seat], p = s.p[t.on];
    let x = o.x ?? 0, y = o.y ?? 0;
    if (o.to) {
      const dx = o.to.x - p.x, dy = o.to.y - p.y, d = Math.hypot(dx, dy);
      const m = d < 4 ? 0 : ((o.k ?? 1) * Math.min(1, d / 30)) / d;
      x = dx * m; y = dy * m;
    }
    if (o.at) ({ x, y } = o.at);
    return toPad({ x, y, pointing: !!o.at, held: o.held, taps: t.taps + (o.main ? 1 : 0), altTaps: t.alts + (o.alt ? 1 : 0), swapTaps: ('swaps' in t ? t.swaps : 0) + (o.pick !== undefined ? 1 : 0), pick: o.pick });
  };
  const g = {
    s, random, film,
    /** Sets what `seat` does from now on. */
    hand(seat: number, h?: Hand<S>) { hands[seat] = h ?? (() => null); },
    /** Fixes the next draws of chance. */
    roll(...v: number[]) { rolls.push(...v); },
    put(i: number, at: SportSpot) { Object.assign(s.p[i], { x: at.x, y: at.y, vx: 0, vy: 0 }); },
    tick(once: Record<number, Act> = {}) {
      const inputs = s.seats.map((_, k) => pad(k, once[k] ?? hands[k]?.(s, k)));
      step(s, inputs, random);
      if (rolling) film.frames.push(structuredClone(s));
    },
    wait(n: number) { for (let i = 0; i < n; i++) g.tick(); },
    until(done: (s: S) => any, most = 600) {
      for (let i = 0; i < most; i++) { if (done(s)) return; g.tick(); }
      throw new Error(`staged moment stuck in ${s.phase}${'ball' in s ? ` ${s.ball.flight}` : ''} after ${Object.keys(film.marks).join(',') || 'the start'}`);
    },
    /** Starts keeping frames. */
    go() { rolling = true; film.frames = [structuredClone(s)]; },
    mark(name: string) { film.marks[name] = film.frames.length - 1; },
    /** Shows a touch at `at`, or on the first seat's player. */
    tap(at: SportSpot = s.p[s.seats[0].on]) { if (rolling) film.taps.push({ f: film.frames.length - 1, at: { x: at.x, y: at.y } }); },
    /** Holds the outcome on screen for `sec` seconds, even when it ended the match. */
    rest(sec: number) {
      g.mark('done');
      s.over = false;
      if (s.phase === 'pause') s.wait = s.show = Math.max(s.wait, Math.round(sec * 60) + 30);
      g.wait(Math.round(sec * 60));
      return film;
    },
  };
  return g;
}

/** Films a staged moment. `hide` drops text the game draws over the field. */
export function show<S extends Field>(film: Film<S>, o: { open?: Record<string, any>; hide?: string[] } = {}): Take {
  const { frames, marks, taps } = film;
  return {
    open: { seed: 1, w: 480, h: 860, dpr: 2.4, level: 'easy', ...o.open },
    crop: '.z-arena-svg', pad: 6,
    async setup(c) {
      await c.kickoff();
      await c.run((r, [frames, hide]: any) => {
        const w = window as any;
        w.at = 0; w.go = false;
        const put = (f: any) => {
          for (const k of Object.keys(r.state)) delete r.state[k];
          Object.assign(r.state, structuredClone(f));
        };
        put(frames[0]);
        r.input = () => true;
        r.tick = () => {
          if (w.go && w.at < frames.length - 1) put(frames[++w.at]);
          return true;
        };
        if (hide.length) {
          const drop = () => { for (const t of document.querySelectorAll('[data-note]') as any) t.style.visibility = hide.includes(t.textContent) ? 'hidden' : ''; };
          new MutationObserver(drop).observe(document.body, { subtree: true, childList: true, characterData: true });
          drop();
        }
      }, [frames, o.hide ?? []]);
      await c.skip(500);
    },
    async play(c) {
      const m: number[] = await c.fev(() => {
        const t = (document.querySelector('.z-arena-svg > g') as any).getScreenCTM();
        (window as any).go = true;
        return [t.a, t.b, t.c, t.d, t.e, t.f];
      });
      const todo = Object.entries(marks), left = taps.slice();
      let at = 0;
      const note = () => {
        for (const [k, f] of todo) if (f <= at && c.marks[k] === undefined) c.mark(k);
        while (left.length && left[0].f <= at) {
          const { x, y } = left.shift()!.at;
          c.tap(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
        }
      };
      await c.rec(frames.length / 60, async () => { at = await c.fev(() => (window as any).at); note(); });
      at = frames.length;
      note();
    },
  };
}

/** Prints when each mark of a staged moment falls and how it ended. */
export function tell(name: string, film: Film<any>) {
  const z = film.frames[film.frames.length - 1];
  console.log(name, (film.frames.length / 60).toFixed(2) + 's', z.call, z.scores.join('-'), Object.entries(film.marks).map(([k, f]) => `${k}@${(f / 60).toFixed(2)}`).join(' '));
}
