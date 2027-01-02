// Shared by the real-time team sports of the January 1 batch. A seeded match is played offline with the
// game's own rules, and a chosen stretch of it is shown in the live view under a camera that follows play.
import { FPS, type Cap, type Take } from 'kit';
import { versus, contextOf } from 'repo/packages/kit/src/realtime/sim';
import { startOf } from 'repo/packages/kit/src/realtime/tape';
import { toPad } from 'repo/packages/kit/src/play/pad';

type Spot = { x: number; y: number };
const BOTS = ['hard', 'easy'];
export type Steer = (s: any, seat: number, step: number, input: any) => any;

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** A seeded match between a hard computer player for Maya and an easy one. `steer` may replace the input a seat's bot chose. */
async function match(s: any, game: any, seed: number, steer?: Steer) {
  const random = Math.random;
  // Starting a match swaps in the built game's arithmetic, which has no Math.random. The browser launcher needs it.
  const m = await s.start({ seed, level: BOTS[1] });
  Math.random = random;
  const think = game.realtime.bot;
  const played = steer ? { ...game, realtime: { ...game.realtime, bot: (st: any, ctx: any) => steer(st, ctx.seat, ctx.step, think(st, ctx)) } } : game;
  return versus(played, contextOf(m, m.content), startOf(m), copy(m.state), BOTS as any);
}

/** Controls for `seat`: a push or a pointed spot, and presses of the main and second buttons or a pick. */
export function pad(s: any, seat: number, o: { x?: number; y?: number; pointing?: boolean; held?: boolean; main?: boolean; alt?: boolean; pick?: number } = {}) {
  const t = s.seats[seat];
  return toPad({ x: o.x, y: o.y, pointing: o.pointing, held: o.held, taps: t.taps + (o.main ? 1 : 0), altTaps: t.alts + (o.alt ? 1 : 0), swapTaps: t.swaps + (o.pick === undefined ? 0 : 1), pick: o.pick });
}

/** A point Maya's side scored. `steps` holds the stretch before it and ends on it. */
type Point = {
  seed: number;
  at: number;
  now: any;
  steps: any[];
  /** Indexes of the steps where `f` holds. */
  when: (f: (now: any, was: any) => boolean) => number[];
  /** Seconds from step `i` to the point. */
  before: (i: number) => number;
};
type Rated = { kind: string; worth: number; note?: string } | null | undefined | false;

/** Plays `count` seeded matches and prints the best few points of each kind, as `rate` judges them. */
export async function scout(s: any, game: any, count: number, rate: (e: Point) => Rated, o: { back?: number; steer?: Steer; more?: (now: any, was: any) => string | false } = {}) {
  const rate0 = game.realtime.rate, keep = Math.round((o.back ?? 4) * rate0);
  const found: Record<string, { worth: number; line: string }[]> = {};
  for (let seed = 1; seed <= count; seed++) {
    const v = await match(s, game, seed, o.steer);
    const past: any[] = [];
    while (!v.sim.result) {
      past.push(copy(v.sim.state));
      if (past.length > keep) past.shift();
      v.tick();
      const now = v.sim.state;
      if (past.length < keep || !scored(now, past[past.length - 1]) || v.sim.result) continue;
      const steps = [...past, copy(now)];
      const r = rate({ seed, at: v.sim.step, now, steps, when: (f) => steps.flatMap((b, i) => (i && f(b, steps[i - 1]) ? [i] : [])), before: (i) => (keep - i) / rate0 });
      if (r) (found[r.kind] ??= []).push({ worth: r.worth, line: `${r.kind} ${seed} ${v.sim.step} worth ${Math.round(r.worth)} ${r.note ?? ''} | ${story(past, now, o.more, rate0)}` });
    }
  }
  for (const l of Object.values(found)) for (const x of l.sort((a, b) => b.worth - a.worth).slice(0, 6)) console.log(x.line);
}

/** Whether the step from `was` to `now` raised call `name` for `side`. */
export const called = (now: any, was: any, name: string, side = 0) => now.call === name && now.last === side && (was.call !== name || now.show > was.show);
const scored = (now: any, was: any) => now.scores[0] > was.scores[0];

export type Highlight = {
  seed: number;
  /** The step of the moment, marked `hit`. */
  at: number;
  /** Seconds shown before and after it. */
  lead?: number;
  tail?: number;
  /** Seconds shown on the clock at the start. Play itself is untouched. */
  clock?: number;
  /** Where the camera looks, in field units. Defaults to the ball. `film` is the whole stretch. */
  look?: (s: any, film: any[], i: number) => Spot;
  /** Seconds the camera eases over. */
  ease?: number;
  /** How far down the frame a call such as "Goal!" sits. */
  call?: number;
  steer?: Steer;
  /** Adjusts the recorded frames before they are shown, such as where a player seems to aim. */
  dress?: (film: any[]) => void;
};

/** Small countdowns that clutter a phone-sized frame. */
const HIDE = ['match', 'hold', 'rest', 'stall', 'dash'].map((t) => `[data-timer=${t}]`).join(',');

/** Films one stretch of a seeded match. */
export function highlight(game: any, o: Highlight): Take {
  const { seed, at, lead = 3, tail = 1.2, look = (s: any) => s.ball, call = 0.5, ease = 0.35 } = o;
  const rate = game.realtime.rate, pre = Math.round(0.3 * rate);
  let film: any[] = [], path: number[] = [], height = 0;
  return {
    open: { seed, w: 480, h: 860, dpr: 2.5, autopilot: 'hard', level: 'easy', css: `.z-arena-over{top:var(--film-top,0);bottom:var(--film-bottom,0)}${HIDE}{display:none}` },
    chosen: { ...o, look },
    async prepare(s: any) {
      const v = await match(s, game, seed, o.steer);
      const from = at - Math.round(lead * rate) - pre, to = at + Math.round(tail * rate);
      while (v.sim.step < from && !v.sim.result) v.tick();
      if (v.sim.step < from) throw new Error(`seed ${seed} ends before step ${from}`);
      const c0 = v.sim.state.clock;
      film = [];
      while (v.sim.step <= to) {
        const f = copy(v.sim.state);
        if (o.clock) f.clock = Math.round(o.clock * rate) - (c0 - f.clock);
        film.push(f);
        if (v.sim.result) break;
        v.tick();
      }
      o.dress?.(film);
    },
    async setup(c: Cap) {
      await c.kickoff(true);
      await c.run((run, film: any[]) => {
        const w = window as any;
        run.tick();
        const put = (f: any) => {
          const st = run.state;
          for (const k of Object.keys(st)) delete st[k];
          Object.assign(st, structuredClone(f));
        };
        w.film = { at: 0, until: 0 };
        put(film[0]);
        run.tick = () => {
          if (w.film.at < w.film.until && w.film.at < film.length - 1) put(film[++w.film.at]);
          return true;
        };
      }, film);
      await c.skip(100);
      await c.fev((n: number) => { (window as any).film.until = n; }, pre);
      await c.skip(500);

      const b = await c.box('.z-arena-svg');
      const m: number[] = await c.fev(() => {
        const t = (document.querySelector('.z-arena-svg > g') as any).getScreenCTM();
        return [t.a, t.b, t.c, t.d, t.e, t.f];
      });
      const pad = 4, width = Math.round(b.width + 2 * pad), top = b.y - pad;
      height = Math.min(Math.round(b.height + 2 * pad), Math.round(width / 0.85));
      const most = b.height + 2 * pad - height;
      const raw = film.map((f, i) => { const p = look(f, film, i); return Math.max(0, Math.min(most, m[1] * p.x + m[3] * p.y + m[5] - top - height / 2)); });
      // Two passes of a wide average give an easy glide.
      const glide = (l: number[], r: number) => l.map((_, i) => {
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += l[Math.max(0, Math.min(l.length - 1, i + k))];
        return sum / (2 * r + 1);
      });
      const r = Math.round(rate * ease);
      path = glide(glide(raw, r), r);
      c.setClip({ x: b.x - pad, y: top, width, height });
      await place(c, path[pre]);
    },
    async play(c: Cap) {
      const hit = Math.round(lead * rate), total = hit + Math.round(tail * rate);
      await c.rec(total / rate, async (i: number) => {
        const k = Math.round(((i + 1) * rate) / FPS);
        if (k >= hit && c.marks.hit === undefined) c.mark('hit');
        await place(c, path[Math.min(path.length - 1, pre + k)], pre + k);
      });
    },
  } as Take;

  // The field slides under a fixed frame, so the camera can move by less than a pixel.
  async function place(c: Cap, y: number, until?: number) {
    const mid = y + height * call - 4;
    await c.fev(([y, mid, until]: number[]) => {
      const box = document.querySelector('.z-arena-box') as HTMLElement, h = box.clientHeight;
      box.style.translate = `0 ${-y}px`;
      box.style.setProperty('--film-top', `${mid - 60}px`);
      box.style.setProperty('--film-bottom', `${h - mid - 60}px`);
      if (until !== null) (window as any).film.until = until;
    }, [y, mid, until ?? null]);
  }
}

/** What happened over `past` and `now`: passes, calls, and anything `more` names, each with seconds before the end. */
function story(past: any[], now: any, more: (now: any, was: any) => string | false = () => false, rate = 60) {
  const all = [...past, now], out: string[] = [];
  for (let i = 1; i < all.length; i++) {
    const a = all[i - 1], b = all[i], t = ((all.length - 1 - i) / rate).toFixed(1);
    if (b.ball.flight && b.ball.flight !== a.ball.flight) out.push(`${b.ball.flight}${b.ball.side}@${t}`);
    if (b.call && (b.call !== a.call || b.show > a.show)) out.push(`${b.call.toUpperCase()}${b.last}@${t}`);
    if (b.phase !== a.phase) out.push(`${b.phase}@${t}`);
    const x = more(b, a);
    if (x) out.push(`${x}@${t}`);
  }
  return out.join(' ');
}
