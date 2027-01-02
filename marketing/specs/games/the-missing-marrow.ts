import { video, type Cap, type Take } from 'kit';
import * as R from 'repo/games/the-missing-marrow/rules';
import { bit, notesOf, open, pairs, maybe } from 'repo/games/the-missing-marrow/notes';
import { press } from './shared/paced';

const notes = (s: any) => notesOf(R.see(s, 0), 0);
const left = (s: any) => { const k = notes(s); return [open(k, false).length, open(k, true).length]; };

/**
 * The viewer's questions. Early on each rules out one card. Then the viewer asks one player about the
 * hidden pair and, hearing neither, asks the other about another villager. Last, that other player also
 * has neither card of the hidden pair, which proves it, and the viewer solves in the same turn.
 */
function choose(m: any, seat: number) {
  const s = m.state;
  if (seat) return null;
  const k = notes(s), n = s.at.length;
  const A = s.owner.indexOf(n), B = s.owner.lastIndexOf(n);
  if (pairs(k).length === 1) return ['guess', [A, B]];
  const [sa, sb] = left(s);
  const opts: any[] = [];
  for (const a of R.choices(s)) for (const b of open(k, true)) for (let to = 1; to < n; to++) {
    const held = [a, b].filter((c) => s.owner[c] === to);
    opts.push({ a, b, to, held, walk: Math.abs(R.steps(s.at[0], a)) });
  }
  opts.sort((p, q) => q.walk - p.walk);
  const one = (o: any, c: number) => o.held.length === 1 && o.held[0] === c && maybe(k, c);
  const truth = (o: any) => o.a === A && o.b === B;
  const probed = s.log.some((t: any) => t.by === 0 && t.shown < 0);
  let o;
  if (s.again) {
    const prev = s.log.at(-1);
    o = opts.find((o) => o.to !== prev.to && o.b !== prev.who && one(o, o.b));
  } else if (probed) {
    o = opts.find((o) => truth(o) && k.can[B] & bit(o.to));
  } else {
    const stall = opts.find((o) => sa > 3 && one(o, o.a) && o.b === B);
    const who = opts.find((o) => sb > 4 && one(o, o.b) && maybe(k, o.a) && o.a !== A);
    o = s.round % 2 ? (who ?? stall) : (stall ?? who);
    o ??= opts.find((o) => truth(o) && o.walk > 0 && opts.some((p) => p.a === A && p.to !== o.to && one(p, p.b)));
  }
  return o ? ['ask', [o.a, o.b, o.to]] : null;
}

const SEED = 1;
const card = (c: number) => `[data-card="${R.nameOf(c)}"]`;
const NAMES = ['Maya', 'Theo', 'Priya'];
const until = (c: Cap, sec: number) => c.rec(Math.max(0.1, sec - c.n / 30));
const live = (c: Cap) => c.recUntil(() => c.loc('.mm-card[data-can]').count(), 3);

/** Asks one question with real taps. */
async function ask(c: Cap, [a, b, to]: number[], mark: string, pace: number, again = false) {
  if (!again) await press(c, card(a), pace);
  await press(c, card(b), pace);
  c.mark(mark);
  await press(c, c.btn(`Ask ${NAMES[to]}`));
}

/** Films the viewer's moves from move `at` of the match. */
function turn(at: number, act: (c: Cap, moves: any[]) => Promise<void>, css = ''): Take {
  let moves: any[] = [];
  return {
    open: { seed: SEED, level: 'easy', speed: 'brisk', w: 560, h: 760, room: 500, dpr: 2, css: `.z-beside-side > details,.z-seats,.z-status,.mm-round{display:none!important}.mm-controls{min-height:52px!important}${css}` },
    async prepare(s, o) {
      const r = await s.play(await s.start(o), undefined, 100, choose);
      moves = r.log.slice(at).map((l: any) => l.move[1]);
      return { replay: r.log.slice(0, at), hold: true };
    },
    async setup(c) {
      await c.skip(2500, 100);
      await c.around(['.mm-green', '.mm-crowd', '.mm-controls'], 12);
    },
    play: (c) => act(c, moves),
  };
}

export default video({
  hook: 'Find out who stole the prize vegetable',
  caption: 'Three to six players walk around a village show, asking each other about the stalls and suspects.',
  takes: {
    a: turn(3, async (c, [q]) => {
      await c.rec(0.4);
      await ask(c, q, 'ask', 0.7);
      await until(c, 4.4);
    }, '.mm-solve{display:none!important}'),
    b: turn(19, async (c, [q, r]) => {
      await c.rec(0.3);
      await ask(c, q, 'miss', 0.5);
      await c.rec(0.8);
      await live(c);
      await c.rec(0.3);
      await ask(c, r, 'ask', 0.5, true);
      await until(c, 5.2);
    }, '.mm-solve{display:none!important}'),
    c: turn(23, async (c, [q]) => {
      await c.rec(0.3);
      await ask(c, q, 'miss', 0.45);
      await c.rec(0.8);
      await live(c);
      await c.rec(0.5);
      await press(c, '.mm-solve', 0.6);
      c.mark('solve');
      await press(c, c.btn(/^Guess/));
      await c.rec(1.8);
    }),
  },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Rule out every card a rival shows you' },
    { take: 'b', from: 0, to: 'end', cap: 'When they have neither, ask again' },
    { take: 'c', from: 0, to: 'end', cap: 'Nobody has these two, so you win' },
  ],
  find: {
    async story(s, n = '100') {
      for (let seed = 1; seed <= +n; seed++) {
        const r = await s.play(await s.start({ seed, level: 'easy' }), undefined, 100, choose);
        if (r.match.result?.winners?.[0] !== 0) continue;
        const st = r.match.state, N = st.at.length;
        const line = r.log.map((l: any, i: number) => {
          const t = st.log[i], a = r.hist[i].state, b = r.hist[i + 1].state;
          if (l.seat) return t.to === R.GUESS ? 'g' : '';
          if (t.to === R.GUESS) return `${i}:WIN`;
          return `${i}:${R.nameOf(t.from)}>${R.nameOf(t.stall)}+${R.nameOf(t.who)}@${t.to}=${t.shown < 0 ? '-' : R.nameOf(t.shown)}(${left(a)}>${left(b)})`;
        }).filter(Boolean).join(' ');
        console.log(seed, R.nameOf(st.owner.lastIndexOf(N)), '@', R.nameOf(st.owner.indexOf(N)), line);
      }
    },
  },
});
