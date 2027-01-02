import { video, type Cap, type Take } from 'kit';
import * as R from 'repo/games/the-missing-marrow/rules';
import { notesOf, open, pairs, maybe } from 'repo/games/the-missing-marrow/notes';
import { press } from './shared/paced';

const notes = (s: any) => notesOf(R.see(s, 0), 0);
const left = (s: any) => { const k = notes(s); return [open(k, false).length, open(k, true).length]; };
// The camera stays on the lower stalls and the first row of villagers, which sit close together.
const low = (c: number) => c >= 4 && c <= 6;
const front = (c: number) => c >= 8 && c <= 12;

/**
 * The viewer's questions. The filmed ones happen in the lower stalls about the first row of villagers:
 * an early one that rules out a villager; one where the first player asked has neither card and the
 * second shows the villager; and the one that leaves a single villager.
 */
function choose(m: any, seat: number) {
  const s = m.state;
  if (seat) return null;
  const k = notes(s), n = s.at.length;
  const A = s.owner.indexOf(n), B = s.owner.lastIndexOf(n);
  if (pairs(k).length === 1) return ['guess', [A, B]];
  const [sa, sb] = left(s);
  const opts: any[] = [];
  for (const a of R.choices(s)) for (let b = R.RING; b < s.owner.length; b++) for (let to = 1; to < n; to++) {
    const held = [a, b].filter((c) => s.owner[c] === to);
    opts.push({ a, b, to, held, walk: Math.abs(R.steps(s.at[0], a)) });
  }
  opts.sort((p, q) => q.walk - p.walk);
  const one = (o: any, c: number) => o.held.length === 1 && o.held[0] === c && maybe(k, c);
  const seen = (o: any) => low(o.a) && low(s.at[0]) && front(o.b);
  const twice = (o: any) => seen(o) && maybe(k, o.b) && !o.held.length && opts.some((p) => p.a === o.a && p.b === o.b && p.to !== o.to && one(p, o.b));
  const fronts = open(k, true).filter((c) => front(c) && c !== B).length;
  let o;
  if (s.again) {
    const prev = s.log.at(-1);
    o = opts.find((o) => o.to !== prev.to && o.b === prev.who && one(o, o.b));
  } else if (s.round === 1) {
    o = opts.find((o) => seen(o) && o.walk > 0 && maybe(k, o.a) && one(o, o.b));
  } else if (sa === 1 && sb === 3) {
    o = opts.find((o) => o.a === A && twice(o));
  } else if (sa === 1 && sb === 2) {
    o = opts.find((o) => seen(o) && o.a === A && one(o, o.b));
  } else {
    const near = [...opts].sort((p, q) => Math.abs(R.steps(p.a, A)) - Math.abs(R.steps(q.a, A)));
    const stall = near.find((o) => sa > 1 && one(o, o.a) && o.b === B);
    const who = near.find((o) => sb > 3 && one(o, o.b) && (!front(o.b) || fronts > (s.round ? 2 : 3)));
    o = s.round === 0 ? (stall ?? who) : (who ?? stall);
  }
  return o ? ['ask', [o.a, o.b, o.to]] : null;
}

const SEED = 269;
const card = (c: number) => `[data-card="${R.nameOf(c)}"]`;
const until = (c: Cap, sec: number) => c.rec(Math.max(0.1, sec - c.n / 30));
const live = (c: Cap) => c.recUntil(() => c.loc('.mm-card[data-can]').count(), 3);
// Cards outside the frame are hidden so that no slivers of them show at its edges.
const HIDE = '.z-beside-side > details,.z-seats,.z-status,.mm-round,.mm-controls{display:none!important}.mm-green > .mm-card:nth-child(-n+3),.mm-crowd > .mm-card:nth-child(n+6){visibility:hidden!important}';

/** Picks the cards with real taps, then asks. */
async function ask(c: Cap, q: number[], mark: string, pace: number, again = false) {
  if (!again) {
    await press(c, card(q[0]), pace);
    await press(c, card(q[1]), pace);
  }
  c.mark(mark);
  await c.move(['ask', q]);
}

/** Films the viewer's moves from move `at` of the match, close on the lower stalls and first villagers. */
function turn(at: number, act: (c: Cap, moves: any[][]) => Promise<void>): Take {
  let moves: any[][] = [];
  return {
    open: { seed: SEED, level: 'easy', speed: 'brisk', w: 380, h: 760, room: 500, dpr: 3, css: HIDE },
    async prepare(s, o) {
      const r = await s.play(await s.start(o), undefined, 100, choose);
      moves = r.log.slice(at).map((l: any) => l.move);
      return { replay: r.log.slice(0, at), hold: true };
    },
    async setup(c) {
      await c.skip(2500, 100);
      const g = await c.box('.mm-green'), mid = await c.box(card(7)), row = await c.box(card(8));
      const x = Math.max(0, g.x - 8), y = mid.y - 14;
      c.setClip({ x, y, width: Math.min(380 - x, g.width + 16), height: row.y + row.height + 14 - y });
    },
    play: (c) => act(c, moves),
  };
}

/** Plays the rivals' turns between two frames. */
async function pass(c: Cap, moves: any[][]) {
  for (const mv of moves) {
    const before = await c.ev(() => (window as any).cap.moved);
    await c.ev((mv) => (window as any).cap.bot(mv), mv);
    await c.until(async () => (await c.ev(() => (window as any).cap.moved)) > before, 3000);
  }
  await c.skip(4000, 100);
  // Their sounds would all land on one frame.
  await c.ev((f) => { const all = (window as any).sounds; for (let i = all.length - 1; i >= 0; i--) if (all[i].f >= f) all.splice(i, 1); }, c.n - 1);
}

export default video({
  hook: 'Find out who stole the prize vegetable',
  caption: 'Three to six players walk around a village show, asking each other about the stalls and suspects.',
  takes: {
    a: turn(3, async (c, [q]) => {
      await c.rec(0.4);
      await ask(c, q[1], 'ask', 0.8);
      await until(c, 4.4);
    }),
    b: turn(14, async (c, [q, r]) => {
      await c.rec(0.3);
      await ask(c, q[1], 'miss', 0.6);
      await c.rec(0.8);
      await live(c);
      await c.rec(0.8);
      await ask(c, r[1], 'ask', 0.5, true);
      await c.rec(2);
    }),
    c: turn(19, async (c, [q, ...rest]) => {
      await c.rec(0.3);
      await ask(c, q[1], 'ask', 0.6);
      await c.rec(2);
      await pass(c, rest.slice(0, -1));
      c.mark('solve');
      await c.move(rest.at(-1));
      await c.rec(2);
    }),
  },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: "Theo shows the farmer, ruling him out" },
    { take: 'b', from: 0, to: 'end', cap: 'Priya has no sailor card, so ask Theo' },
    { take: 'c', from: 0, to: 'end', cap: "Name the mayor, the last suspect, to win" },
  ],
  find: {
    async story(s, n = '300') {
      for (let seed = 1; seed <= +n; seed++) {
        const st0 = await s.start({ seed, level: 'easy' });
        const o0 = st0.state.owner, A = o0.indexOf(3), B = o0.lastIndexOf(3);
        if (!low(A) || !front(B)) continue;
        const r = await s.play(st0, (m: any) => m.turn[0] === 0 && !choose(m, 0), 100, choose);
        if (r.match.result?.winners?.[0] !== 0) continue;
        const st = r.match.state;
        const line = r.log.map((l: any, i: number) => {
          const t = st.log[i], a = r.hist[i].state, b = r.hist[i + 1].state;
          if (l.seat) return t.to === R.GUESS ? 'g' : '';
          if (t.to === R.GUESS) return `${i}:WIN`;
          return `${i}:${R.nameOf(t.from)}>${R.nameOf(t.stall)}+${R.nameOf(t.who)}@${t.to}=${t.shown < 0 ? '-' : R.nameOf(t.shown)}(${left(a)}>${left(b)})`;
        }).filter(Boolean).join(' ');
        console.log(seed, R.nameOf(B), '@', R.nameOf(A), line);
      }
    },
  },
});
