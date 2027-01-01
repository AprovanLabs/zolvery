import {
  defineMini,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  type Move,
  withDoubles,
  without,
} from 'zolvery';
import {
  apply,
  BAR,
  CHECKERS,
  type Hop,
  legal,
  OFF,
  pips,
  see,
  type Turn,
  target,
  turnsFor,
} from './board';
import { evaluate } from './bot';
import { mayDouble, over, type State, type Won } from './match';

const W = 296;
const H = 250;
const CW = 41;
const RH = 62;
const SIDE = CW * 6 + 4;
const KINDS = ['', '', 'gammon', 'backgammon'];
/** Most ways of tapping out a turn. */
const MOST = 240;
const MOST_TURNS = 120;

const q = (v: number) => Math.round(v * 10) / 10;
const checkers = (n: number) => `${n} checker${n === 1 ? '' : 's'}`;
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const short = (p: number) => (p === BAR ? 'bar' : p === OFF ? 'off' : String(p));
const keyOf = (pos: number[]) => pos.join();

const PIPS: number[][][] = [
  [],
  [[0, 0]],
  [
    [-1, -1],
    [1, 1],
  ],
  [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ],
  [
    [-1, -1],
    [1, -1],
    [0, 0],
    [-1, 1],
    [1, 1],
  ],
  [
    [-1, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [1, 1],
  ],
];

/** Joins hops of one checker and notes hits. */
function legs(start: number[], hops: Hop[]) {
  const pos = start.slice();
  const out: { from: number; to: number; via: number[]; hits: number[] }[] = [];
  const hits: number[] = [];
  for (const [f, t] of hops) {
    const hit = apply(pos, f, t);
    if (hit) hits.push(t);
    const on = out.find((l) => l.to === f);
    if (on) {
      on.via.push(f);
      on.to = t;
      if (hit) on.hits.push(t);
    } else out.push({ from: f, to: t, via: [], hits: hit ? [t] : [] });
  }
  return { out, hits, pos };
}

function group(words: string[]) {
  return [...new Set(words)]
    .map((w) => {
      const n = words.filter((x) => x === w).length;
      return n > 1 ? `${w}(${n})` : w;
    })
    .join(' ');
}

const notation = (start: number[], hops: Hop[]) =>
  group(legs(start, hops).out.map((l) => `${short(l.from)}/${short(l.to)}`));

function aloud(start: number[], hops: Hop[]) {
  const { out } = legs(start, hops);
  const one = (l: (typeof out)[number]) =>
    l.to === OFF ? `bear off from ${short(l.from)}` : `${short(l.from)} to ${short(l.to)}`;
  const words = out.map(one);
  const parts = [...new Set(words)].map((w) => {
    const n = words.filter((x) => x === w).length;
    return n > 1 ? `${w} ${n === 2 ? 'twice' : `${n} times`}` : w;
  });
  const text = parts.join(', ');
  const label = text.startsWith('bear') ? `B${text.slice(1)}` : `Move ${text}`;
  return label.length <= 80 ? label : `Play ${notation(start, hops)}`;
}

interface Way {
  taps: number[];
  asks: string[];
  hops: Hop[];
  key: string;
}

const told = (hops: Hop[]) => hops.map(([f, t]) => `${short(f)}/${short(t)}`).join(' ');

/** Every order of playing two different dice, with a run of both as one step too. */
function pairWays(start: number[], dice: number[]): Way[] {
  const out: Way[] = [];
  const seen = new Set<string>();
  const add = (taps: number[], asks: string[], hops: Hop[], pos: number[]) => {
    const k = taps.join();
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ taps, asks, hops, key: keyOf(pos) });
  };
  const first = legal(start, dice).sort((a, b) => a[2] - b[2]);
  const runs: [number[], string[], Hop[], number[]][] = [];
  for (const a of first) {
    const pos = start.slice();
    apply(pos, a[0], a[1]);
    const rest = without(dice, a[2]);
    const next = legal(pos, rest);
    const ask = a[0] === BAR ? 'Where does it come in?' : `Where does ${a[0]} go?`;
    if (!next.length) {
      add([a[0], a[1]], [ask], [a], pos);
      continue;
    }
    for (const b of next) {
      const end = pos.slice();
      apply(end, b[0], b[1]);
      add(
        [a[0], a[1], b[0], b[1]],
        [ask, `${told([a])}. Now play the ${b[2]}`, `${told([a])}. Where does ${short(b[0])} go?`],
        [a, b],
        end,
      );
      if (b[0] === a[1]) runs.push([[a[0], b[1]], [ask], [a, b], end]);
    }
  }
  for (const r of runs) add(...r);
  return out;
}

const doubleAsks = (hops: Hop[]) =>
  hops
    .slice(1)
    .map(
      (_, i) =>
        `${group(hops.slice(0, i + 1).map(([f, t]) => `${short(f)}/${short(t)}`))}. Tap the next checker`,
    );

/** Doubles: each tap on a checker moves it one die. */
function doubleWays(start: number[], die: number, depth: number, keep: Set<string> | null) {
  const out: Way[] = [];
  const pos = start.slice();
  const hops: Hop[] = [];
  let budget = 0;
  const walk = (free: boolean, cap: number) => {
    if (out.length >= cap || budget-- < 0) return;
    if (hops.length === depth) {
      const key = keyOf(pos);
      if (!keep || keep.has(key))
        out.push({ taps: hops.map((h) => h[0]), asks: doubleAsks(hops), hops: hops.slice(), key });
      return;
    }
    let rear = BAR;
    while (rear > 0 && pos[rear] <= 0) rear--;
    // Without free order, checkers move from the back forward.
    const top = free || !hops.length ? rear : Math.min(rear, hops[hops.length - 1][0]);
    for (let from = top; from >= (rear === BAR ? BAR : 1); from--) {
      const to = target(pos, from, die, rear);
      if (to < 0) continue;
      const hit = apply(pos, from, to);
      hops.push([from, to, die]);
      walk(free, cap);
      hops.pop();
      pos[from]++;
      pos[to] = hit ? -1 : pos[to] - 1;
    }
  };
  budget = 3000;
  walk(true, MOST + 1);
  if (out.length <= MOST && budget >= 0) return { ways: out, free: true };
  out.length = 0;
  budget = 6000;
  walk(false, 2000);
  return { ways: out, free: false };
}

function won(w: Won) {
  return `{${w.seat}} won ${KINDS[w.kind] ? `a ${KINDS[w.kind]} for ` : ''}${pts(w.points)}`;
}

export default defineMini<State>({
  accent: 'sand',
  watch: false,
  things: {
    go: { icon: 'move' },
    hit: { icon: 'attack', aliases: ['hit', 'blot'] },
    off: { icon: 'score', aliases: ['bear off'] },
  },
  view(s, { me, myTurn, result, watching }) {
    const them = 1 - me;
    const mine = s.sides[me];
    const theirs = s.sides[them];
    const live = myTurn && !result && !watching;
    const long = s.length > 1;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [q(x), q(y)], size, fill });
    const disc = (x: number, y: number, r: number, seat: number) =>
      shapes.push({ circle: [q(x), q(y), r], fill: seat, line: 'ink', width: 1.3 });

    const landed = new Set<number>();
    if (s.last)
      for (const { to } of legs(Array(26).fill(0), s.last.hops).out)
        if (to > 0) landed.add(s.last.seat === me ? to : 25 - to);

    // Four rows of six, winding from 24 at the top left down to 1 at the bottom left.
    const cellOf = (p: number): [number, number] => {
      const k = 24 - p;
      const row = Math.floor(k / 6);
      const col = row % 2 ? 5 - (k % 6) : k % 6;
      return [col * CW, 1 + row * RH];
    };
    shapes.push({ rect: [0, 1, CW * 6, RH * 4, 4], fill: 'paper', line: 'ink', width: 1.5 });
    shapes.push({ rect: [1, 1 + RH * 3, CW * 6 - 2, RH - 1, 3], fill: 'tint' });
    for (let p = 24; p >= 1; p--) {
      const [x, y] = cellOf(p);
      const cx = x + CW / 2;
      const n = mine[p] || theirs[25 - p];
      const seat = mine[p] ? me : them;
      shapes.push({
        path: [x + 3, y + RH - 1, x + CW - 3, y + RH - 1, q(cx), y + 14],
        closed: true,
        fill: landed.has(p) ? 'green' : p % 2 ? 'accent' : 'soft',
      });
      text(String(p), cx, y + 8, 10.5, p <= 6 ? 'deep' : 'muted');
      const shown = Math.min(n, 4);
      const step = shown > 3 ? 9.5 : shown > 2 ? 13 : 17;
      for (let i = 0; i < shown; i++) disc(cx, y + RH - 10 - i * step, 9, seat);
      if (n > 3) text(String(n), cx, y + RH - 10 - (shown - 1) * step, 11);
      spots.push({
        id: `p${p}`,
        r: [x, y, CW, RH],
        label: `Point ${p}`,
        a11y: {
          label: `Point ${p}, ${n ? `{${seat}'s} ${checkers(n)}` : 'empty'}`,
          about: [p <= 6 && 'in your home board', landed.has(p) && 'moved here last turn'],
        },
      });
    }
    // The way around the bends.
    for (let row = 1; row < 4; row++) {
      const y = 1 + row * RH;
      const right = row % 2 === 1;
      shapes.push({
        path: right ? [0, y, CW * 5 + 4, y] : [CW - 4, y, CW * 6, y],
        line: 'ink',
        width: 1.2,
      });
      const bx = right ? CW * 6 - 6 : 6;
      shapes.push({ path: [bx - 4, y + 4, bx + 4, y + 4, bx, y + 11], closed: true, fill: 'ink' });
    }

    // Bar, dice, and tray beside the board.
    const sw = W - SIDE - 1;
    const sx = SIDE + sw / 2;
    const box = (y: number, h: number, fill: MiniPaint = 'soft') =>
      shapes.push({ rect: [SIDE, y, sw, h, 6], fill, line: 'ink', width: 1.2 });
    const held = (seat: number, n: number, y: number) => {
      disc(sx - 8, y, 8, seat);
      text(String(n), sx + 10, y, 13, n ? 'ink' : 'faint');
    };
    box(1, 58);
    text('Bar', sx, 11, 11, 'muted');
    held(me, mine[BAR], 28);
    held(them, theirs[BAR], 47);
    spots.push({
      id: `p${BAR}`,
      r: [SIDE, 1, sw, 58],
      label: 'Bar',
      a11y: {
        label: `Bar, {${me}'s} ${checkers(mine[BAR])}`,
        about: [theirs[BAR] > 0 && `{${them}'s} ${checkers(theirs[BAR])} too`],
      },
    });
    const trayY = H - 59;
    box(trayY, 58, mine[OFF] === CHECKERS ? 'hold' : 'soft');
    text('Off', sx, trayY + 10, 11, 'muted');
    held(me, mine[OFF], trayY + 27);
    held(them, theirs[OFF], trayY + 46);
    spots.push({
      id: `p${OFF}`,
      r: [SIDE, trayY, sw, 58],
      label: 'Tray',
      a11y: {
        label: `{${me}'s} tray, ${mine[OFF]} borne off`,
        about: [theirs[OFF] > 0 && `{${them}} {${them}:have|has} borne off ${theirs[OFF]}`],
      },
    });

    const dice = s.dice.length ? s.dice : (s.thrown?.dice ?? []);
    const thrower = s.dice.length ? s.turn : (s.thrown?.seat ?? s.turn);
    const doubles = dice.length === 2 && dice[0] === dice[1];
    const moves: MiniMove[] = [];
    const cube = s.cube;
    const answering = live && cube.offered;
    const rolling = live && !cube.offered && !s.dice.length;
    const button = (id: string, y: number, a: string, b: string, main: boolean, m: MiniTap) => {
      shapes.push({
        rect: [SIDE, y, sw, 58, 8],
        fill: main ? 'ink' : 'paper',
        line: 'ink',
        width: 1.5,
      });
      text(a, sx, y + (b ? 22 : 29), a.length > 5 ? 11 : 13, main ? 'paper' : 'ink');
      if (b) text(b, sx, y + 39, 12, main ? 'paper' : 'ink');
      spots.push({ id, r: [SIDE, y, sw, 58], label: `${a} ${b}`.trim() });
      moves.push({ ...m, to: `scene:${id}` });
    };

    if (answering) {
      button('take', 64, 'Take', `at ${cube.value * 2}`, true, {
        move: ['take'],
        a11y: {
          label: `Take the double at ${cube.value * 2}`,
          icon: 'yes',
          aliases: ['take', 'take it', 'accept'],
          about: ['you own the cube after this'],
        },
      });
      button('drop', 128, 'Drop', `−${cube.value}`, false, {
        move: ['drop'],
        label: `Drop and lose ${pts(cube.value)}`,
        confirm: true,
        a11y: {
          label: `Drop and concede ${pts(cube.value)}`,
          icon: 'pass',
          aliases: ['drop', 'decline'],
        },
      });
    } else if (rolling) {
      button('roll', 64, 'Roll', '', true, {
        move: ['roll'],
        a11y: { label: 'Roll the dice', icon: 'roll' },
      });
      if (mayDouble(s))
        button('double', 128, 'Double', `to ${cube.value * 2}`, false, {
          move: ['double'],
          a11y: {
            label: `Double to ${cube.value * 2}`,
            icon: 'bid',
            aliases: ['double', 'offer a double', 'raise the stakes'],
            about: [`{${them}} must take or drop`],
          },
        });
    } else if (dice.length) {
      const y0 = long ? 64 : 78;
      dice.forEach((d, i) => {
        const cy = y0 + 17 + i * 38;
        shapes.push({
          rect: [q(sx - 17), cy - 17, 34, 34, 7],
          fill: s.dice.length ? 'paper' : 'soft',
          line: s.dice.length ? 'ink' : 'faint',
          width: 1.5,
        });
        for (const [dx, dy] of PIPS[d])
          shapes.push({
            circle: [q(sx + dx * 9), cy + dy * 9, 3.2],
            fill: s.dice.length ? 'ink' : 'faint',
          });
      });
      if (doubles && s.dice.length) text('×4', sx, y0 + 83, 13);
      spots.push({
        r: [SIDE, y0, sw, 72],
        label: `Dice ${dice.join(' and ')}`,
        a11y: {
          label: `{${thrower}'s} dice: ${dice.join(' and ')}`,
          about: [doubles && 'doubles, played four times', !s.dice.length && 'already played'],
        },
      });
      if (long) {
        const c = s.crawford === 1 ? 'No cube' : `Cube ${cube.value}`;
        text(c, sx, 176, 10.5, 'muted');
      }
    }

    const start = see(s.sides, me);
    let forced = false;
    let ordered = false;
    if (live && !cube.offered && s.dice.length) {
      const all = withDoubles(s.dice);
      const turns = turnsFor(start, all, 300);
      const ranked = turns
        .map((t) => ({ t, v: evaluate(t.pos, theirs[OFF]), key: keyOf(t.pos) }))
        .sort((a, b) => b.v - a.v)
        .slice(0, MOST_TURNS);
      const byKey = new Map<string, { t: Turn; move: Move; a11y: MiniTap['a11y']; rank: number }>();
      const labels = new Set<string>();
      ranked.forEach(({ t, key }, rank) => {
        const { hits } = legs(start, t.steps);
        const off = t.pos[OFF] - start[OFF];
        const made: number[] = [];
        for (let p = 1; p <= 24; p++) if (t.pos[p] >= 2 && start[p] < 2) made.push(p);
        let label = aloud(start, t.steps);
        if (labels.has(label)) label = `${label.slice(0, 62)} hitting ${hits.join(' and ')}`;
        if (labels.has(label)) label = `${label.slice(0, 70)} (${rank})`;
        labels.add(label);
        byKey.set(key, {
          t,
          rank,
          move: ['play', t.steps.map(([f, , d]) => [f, d])],
          a11y: {
            label,
            thing: hits.length ? 'hit' : off ? 'off' : 'go',
            about: [
              t.pos[OFF] === CHECKERS && 'wins the game',
              hits.length > 0 && `hits on ${hits.join(' and ')}`,
              off > 0 && `bears off ${checkers(off)}`,
              made.length > 0 && `makes point${made.length > 1 ? 's' : ''} ${made.join(' and ')}`,
            ],
          },
        });
      });
      if (ranked.length === 1) {
        forced = true;
        const only = byKey.get(ranked[0].key)!;
        const h = only.t.steps[0];
        moves.push({
          to: `scene:p${h[1]}`,
          move: only.move,
          a11y: only.a11y,
        });
      } else {
        const isDouble = all.length === 4;
        let ways: Way[];
        if (isDouble) {
          const found = doubleWays(
            start,
            all[0],
            turns[0].steps.length,
            turns.length > MOST_TURNS ? new Set(byKey.keys()) : null,
          );
          ways = found.ways;
          ordered = !found.free;
        } else ways = pairWays(start, all);
        ways = ways.filter((w) => byKey.has(w.key));
        const reached = new Set(ways.map((w) => w.key));
        for (const [key, e] of byKey)
          if (!reached.has(key)) {
            const hops = e.t.steps;
            ways.push({
              taps: isDouble ? hops.map((h) => h[0]) : hops.flatMap((h) => [h[0], h[1]]),
              asks: isDouble
                ? doubleAsks(hops)
                : [
                    'Pick where it goes',
                    `${told(hops.slice(0, 1))}. Move another checker`,
                    'Pick where it goes',
                  ],
              hops,
              key,
            });
          }
        const odd = (w: Way) => (w.hops.join() === byKey.get(w.key)!.t.steps.join() ? 0 : 0.5);
        const rank = (w: Way) => byKey.get(w.key)!.rank + odd(w);
        ways.sort((a, b) => rank(a) - rank(b));
        for (const w of ways.slice(0, MOST + MOST_TURNS)) {
          const e = byKey.get(w.key)!;
          moves.push({
            path: w.taps.map((p) => `scene:p${p}`),
            ask: w.asks.length ? w.asks : undefined,
            move: e.move,
            a11y: e.a11y,
          });
        }
      }
    }

    const passed = s.passed[s.passed.length - 1];
    const pass = passed ? `{${passed.seat}} had no move for ${passed.dice.join('-')}. ` : '';
    const hit = s.last?.hit && s.last.seat !== me ? `{${s.last.seat}} hit a checker. ` : '';
    const roll = s.dice.join(' and ');
    let prompt = '';
    if (result)
      prompt =
        s.won && over(s)
          ? long
            ? won(s.won)
            : KINDS[s.won.kind]
              ? `Won a ${KINDS[s.won.kind]}`
              : ''
          : '';
    else if (cube.offered)
      prompt = answering
        ? `{${s.turn}} doubled to ${cube.value * 2}. Take it?`
        : `{${s.turn}} offered a double to ${cube.value * 2}`;
    else if (!live) prompt = s.won ? won(s.won) : pass.trim();
    else if (!s.dice.length) prompt = `${pass || hit}Roll${mayDouble(s) ? ' or double' : ''}`;
    else if (forced) prompt = `${roll}: only one move. Tap to play it`;
    else if (s.won) prompt = `${won(s.won)}. You start`;
    else if (mine[BAR]) prompt = `${pass || hit || `${roll}. `}Come in from the bar`;
    else if (ordered) prompt = `Double ${s.dice[0]}s: tap checkers from the back on`;
    else if (doubles) prompt = `Double ${s.dice[0]}s: tap a checker to move it ${s.dice[0]}`;
    else if (s.first) prompt = `You won the opening roll, ${roll}`;
    else prompt = pass || hit ? `${pass || hit}Play ${roll}` : `Pick a checker for ${roll}`;

    const lastSaid = s.last
      ? `{${s.last.seat}} played ${[
          ...new Set(
            legs(Array(26).fill(0), s.last.hops).out.map((l) => {
              const n = (p: number) =>
                short(s.last!.seat === me || p === BAR || p === OFF ? p : 25 - p);
              return `${n(l.from)} to ${n(l.to)}`;
            }),
          ),
        ].join(', ')}`
      : '';
    return {
      prompt,
      a11y: {
        label: lastSaid || 'Race all 15 checkers home and bear them off first',
        about: [
          'points are numbered from your side, moving down toward 1',
          long && `first to ${s.length} points`,
          long &&
            (s.crawford === 1
              ? 'no doubling this game'
              : `cube at ${cube.value}${cube.owner === null ? '' : `, owned by {${cube.owner}}`}`),
          long && `pips to go: {${me}} ${pips(mine)}, {${them}} ${pips(theirs)}`,
          pass.trim(),
        ],
      },
      scores: long ? s.score : s.sides.map(pips),
      unit: long ? 'points' : 'pips to go',
      sides: [{ seat: 0 }, { seat: 1 }],
      parts: [
        { a11y: 'Backgammon board', scene: { width: W, height: H, accent: 'sand', shapes, spots } },
      ],
      moves,
    };
  },
});
