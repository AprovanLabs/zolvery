import {
  defineMini,
  type MiniA11y,
  type MiniEntity,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  type Move,
  miniOffer,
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
  routes,
  see,
  store,
  turnsFor,
} from './board';
import { mayDouble, over, type State, type Won } from './match';

const W = 296;
const H = 250;
const CW = 41;
const RH = 62;
const SIDE = CW * 6 + 4;
const KINDS = ['', '', 'gammon', 'backgammon'];

const q = (v: number) => Math.round(v * 10) / 10;
const checkers = (n: number) => `${n} checker${n === 1 ? '' : 's'}`;
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const short = (p: number) => (p === BAR ? 'bar' : p === OFF ? 'off' : String(p));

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

/** A move in words that fit inside a sentence. */
const told = (start: number[], hops: Hop[]) =>
  aloud(start, hops)
    .replace(/^Move /, '')
    .replace(/^B/, 'b');

/** The steps of a draft that can be played from `start`. */
function stepsIn(start: number[], dice: number[], draft: unknown) {
  const pos = start.slice();
  let rest = dice;
  const steps: Hop[][] = [];
  for (const step of Array.isArray(draft) ? draft.slice(0, 4) : []) {
    if (!Array.isArray(step) || !step.length || step.length > rest.length) break;
    const next = pos.slice();
    let left = rest;
    const hops: Hop[] = [];
    for (const h of step) {
      const hop = Array.isArray(h)
        ? legal(next, left).find((l) => l[0] === h[0] && l[1] === h[1] && l[2] === h[2])
        : undefined;
      if (!hop) return { pos, rest, steps };
      apply(next, hop[0], hop[1]);
      left = without(left, hop[2]);
      hops.push(hop);
    }
    pos.splice(0, pos.length, ...next);
    rest = left;
    steps.push(hops);
  }
  return { pos, rest, steps };
}

/** What playing `hops` from `start` does, in words. */
function said(start: number[], hops: Hop[]): MiniA11y {
  const { hits, pos } = legs(start, hops);
  const off = pos[OFF] - start[OFF];
  const made: number[] = [];
  for (let p = 1; p <= 24; p++) if (pos[p] >= 2 && start[p] < 2) made.push(p);
  return {
    label: aloud(start, hops),
    thing: hits.length ? 'hit' : off ? 'off' : 'go',
    about: [
      pos[OFF] === CHECKERS && 'wins the game',
      hits.length > 0 && `hits on ${hits.join(' and ')}`,
      off > 0 && `bears off ${checkers(off)}`,
      made.length > 0 && `makes point${made.length > 1 ? 's' : ''} ${made.join(' and ')}`,
    ],
  };
}

const playOf = (hops: Hop[]): Move => ['play', hops.map(([f, , d]) => [f, d])];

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
  view(s, { me, myTurn, result, watching, draft, voice }) {
    const them = 1 - me;
    const live = myTurn && !result && !watching;
    const playing = live && !s.cube.offered && s.dice.length > 0;
    const start = see(s.sides, me);
    const all = playing ? withDoubles(s.dice) : [];
    const { pos, rest, steps } = stepsIn(start, all, playing ? draft : undefined);
    const hops = steps.flat();
    const sides = hops.length ? store(pos, me, s.sides) : s.sides;
    const mine = sides[me];
    const theirs = sides[them];
    const long = s.length > 1;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [q(x), q(y)], size, fill });
    const disc = (x: number, y: number, r: number, seat: number) =>
      shapes.push({ circle: [q(x), q(y), r], fill: seat, line: 'ink', width: 1.3 });

    const landed = new Set<number>();
    if (hops.length) {
      for (const { to } of legs(start, hops).out) if (to > 0) landed.add(to);
    } else if (s.last)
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
          about: [
            p <= 6 && 'in your home board',
            landed.has(p) && (hops.length ? 'moved here this turn' : 'moved here last turn'),
          ],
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
    let forced = false;
    let done = false;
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
          caution: `Taking makes this game worth ${pts(cube.value * 2)}`,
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
            caution: `Doubling raises the stakes to ${pts(cube.value * 2)}`,
          },
        });
    } else if (playing) {
      // What is left to play, above the buttons that take a step back and end the turn.
      const open = rest.length ? routes(pos, rest) : [];
      done = !open.length;
      const turns = hops.length ? [] : turnsFor(start, all, 2);
      const only = turns.length === 1 ? turns[0].steps : null;
      forced = !!only;
      dice.forEach((d, i) => {
        if (doubles && i === 1) {
          text(`×${rest.length}`, sx + 12, 75, 13, rest.length ? 'ink' : 'faint');
          return;
        }
        const on = rest.includes(d);
        const cx = sx + (i ? 12 : -12);
        const cy = 75;
        shapes.push({
          rect: [q(cx - 11), cy - 11, 22, 22, 5],
          fill: on ? 'paper' : 'soft',
          line: on ? 'ink' : 'faint',
          width: 1.3,
        });
        for (const [dx, dy] of PIPS[d])
          shapes.push({
            circle: [q(cx + dx * 5.5), cy + dy * 5.5, 2.1],
            fill: on ? 'ink' : 'faint',
          });
      });
      spots.push({
        r: [SIDE, 63, sw, 24],
        label: `Dice ${dice.join(' and ')}`,
        a11y: {
          label: `{${me}'s} dice: ${dice.join(' and ')}`,
          about: [
            doubles && 'doubles, played four times',
            hops.length > 0 && (done ? 'all played' : `left to play: ${rest.join(', ')}`),
          ],
        },
      });
      const control = (
        id: string,
        y: number,
        a: string,
        b: string,
        on: boolean,
        main: boolean,
        m: MiniTap,
      ) => {
        const ink: MiniPaint = !on ? 'faint' : main ? 'paper' : 'ink';
        shapes.push({
          rect: [SIDE, y, sw, 46, 8],
          fill: !on ? 'soft' : main ? 'ink' : 'paper',
          line: on ? 'ink' : 'faint',
          width: 1.5,
        });
        text(a, sx, y + (b ? 16 : 23), 13, ink);
        if (b) text(b, sx, y + 32, 12, ink);
        spots.push({ id, r: [SIDE, y, sw, 46], label: `${a} ${b}`.trim() });
        if (on) moves.push({ ...m, to: `scene:${id}` });
      };
      const offered = only ? [] : open;
      const worded = offered.map((r) => said(pos, r.hops));
      const things: Record<string, MiniEntity> = {
        board: { name: 'the board', space: { path: BAR } },
      };
      for (const r of offered)
        things[`c${r.from}`] = {
          name: 'checker',
          kind: 'checker',
          of: 'me',
          in: 'board',
          at: BAR - r.from,
        };
      const spoken = voice
        ? miniOffer(
            { voice },
            {
              things,
              actions: offered.map((r, k) => {
                const used = r.hops.map((h) => h[2]);
                const far = used.reduce((n, d) => n + d, 0);
                return {
                  do: 'move',
                  say: worded[k].label,
                  on: `c${r.from}`,
                  has: {
                    distance:
                      used.length === 2
                        ? {
                            n: far,
                            say: `moves ${far} forward, both dice, the total of ${used.join(' and ')}`,
                          }
                        : far,
                  },
                  note: [
                    ...(worded[k].about ?? []),
                    r.from < BAR && pos[r.from] === 1 && 'a lone checker, a blot',
                  ],
                };
              }),
            },
          )
        : [];
      for (const [k, r] of offered.entries()) {
        const a11y = worded[k];
        const uses =
          doubles && r.hops.length > 1
            ? `${r.hops.length} of the ${dice[0]}s`
            : r.hops.map((h) => h[2]).join(' and ');
        a11y.about = voice
          ? spoken[k].about
          : [`uses ${uses}`, ...(a11y.about ?? []).filter(Boolean)];
        moves.push({
          ...(r.from === BAR
            ? { to: `scene:p${r.to}` }
            : {
                from: `scene:p${r.from}`,
                to: `scene:p${r.to}`,
                ask: `Where does ${r.from} go?`,
              }),
          draft: [...steps, r.hops],
          a11y,
        });
      }
      const last = steps[steps.length - 1];
      control('undo', 91, 'Undo', '', !!last, false, {
        draft: steps.slice(0, -1),
        a11y: {
          label: 'Undo the last step',
          icon: 'undo',
          about: [last && `takes back ${told(start, last)}`],
        },
      });
      const turn = only ?? hops;
      const wins = (only ? turns[0].pos : pos)[OFF] === CHECKERS;
      const whole = said(start, turn);
      control('end', 141, wins ? 'Win' : 'End', wins ? 'game' : 'turn', done || forced, true, {
        move: playOf(turn),
        a11y: {
          label: wins ? 'Win the game' : 'End turn',
          icon: 'yes',
          about: [
            turn.length > 0 && `plays ${told(start, turn)}`,
            ...(whole.about ?? []).filter(Boolean),
          ].slice(0, 5),
          aliases: wins
            ? ['end turn', 'win', 'done', 'finish turn']
            : ['end my turn', 'done', 'finish turn', 'play it', 'submit'],
        },
      });
      if (only) moves.push({ to: `scene:p${only[0][1]}`, move: playOf(only), a11y: whole });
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
    else if (hops.length) {
      const so = notation(start, hops);
      prompt = !done
        ? `${so}. Now play ${doubles ? `${rest.length} more ${rest[0]}${rest.length > 1 ? 's' : ''}` : `the ${rest.join(' and ')}`}`
        : `${so}. ${pos[OFF] === CHECKERS ? 'Win the game' : 'End your turn'} or undo`;
    } else if (s.won) prompt = `${won(s.won)}. You start`;
    else if (mine[BAR]) prompt = `${pass || hit || `${roll}. `}Come in from the bar`;
    else if (doubles) prompt = `Double ${s.dice[0]}s: pick a checker`;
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
        label:
          (hops.length > 0 && `So far this turn: ${told(start, hops)}`) ||
          lastSaid ||
          'Race all 15 checkers home and bear them off first',
        about: [
          'points are numbered from your side, moving down toward 1',
          long && `first to ${s.length} points`,
          long &&
            (s.crawford === 1
              ? 'no doubling this game'
              : `cube at ${cube.value}${cube.owner === null ? '' : `, owned by {${cube.owner}}`}`),
          long && `pips to go: {${me}} ${pips(mine)}, {${them}} ${pips(theirs)}`,
          hops.length > 0 ? lastSaid.length <= 100 && lastSaid : pass.trim(),
        ],
      },
      scores: long ? s.score : sides.map(pips),
      unit: long ? 'points' : 'pips to go',
      sides: [{ seat: 0 }, { seat: 1 }],
      parts: [
        {
          a11y: 'Backgammon board',
          // The board winds through four rows here, so its directions mislead.
          directions: false,
          scene: { width: W, height: H, accent: 'sand', shapes, spots },
        },
      ],
      moves,
      ...(playing ? { draft: { name: 'turn' } } : {}),
    };
  },
});
