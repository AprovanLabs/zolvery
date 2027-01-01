import {
  defineMini,
  type MiniChoice,
  type MiniPaint,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
} from 'zolvery';
import {
  above,
  backers,
  colOf,
  copy,
  earned,
  FINISH,
  JOIN,
  leader,
  leftward,
  mustCall,
  NAMES,
  type News,
  open,
  order,
  over,
  placeOf,
  type Round,
  rowOf,
  STONES,
  type State,
  type Step,
  slide,
  stackAt,
  TIERS,
  worth,
  worthFor,
} from './rules';

const PLACES = ['1st', '2nd', '3rd', '4th'];
const IDS = NAMES.map((n) => n.toLowerCase());
const steps = (n: number) => (n === 1 ? '1 step' : `${n} steps`);
const list = (ks: number[]) => ks.map((k) => NAMES[k]).join(' and ');
const offers = (o: Step[]) => o.map(([k, d]) => `${NAMES[k]} +${d}`).join(', ');

const W = 296;
const LEFT = 28;
const CELL = 53;
const SW = 47;
const SH = 15;
const TALL = STONES * SH + 10;
const H = TALL * 3 + 20;
const xOf = (step: number) => LEFT + colOf(step) * CELL + CELL / 2;
const ground = (row: number) => (3 - row) * TALL - 4;

function trail(from: number, to: number) {
  const out = [xOf(from), ground(rowOf(from))];
  for (let k = from + 1; k <= to; k++) {
    const y = ground(rowOf(k));
    if (rowOf(k) !== rowOf(k - 1)) {
      const x = xOf(k) + (leftward(k) ? 1 : -1) * (CELL / 2 + 1);
      out.push(x, ground(rowOf(k - 1)), x, y);
    }
    out.push(xOf(k), y);
  }
  return out;
}

function tell(e: News) {
  if ('call' in e) return `{${e.by}} called ${NAMES[e.call]} for ${e.worth}.`;
  const load = e.load.length === 1 ? NAMES[e.load[0]] : `${e.load.length} stones`;
  return `{${e.by}} moved ${NAMES[e.stone]} ${e.to - e.from}${e.load.length ? ` with ${load}` : ''}.`;
}

const called = (r: Round, k: number) =>
  backers(r, k).map((i) => `{${i}'s} call for ${r.calls[i]!.worth}`);

export default defineMini<State>({
  scored: true,
  accent: 'stone',
  lines: 0,
  things: {
    curl: { label: 'Curl' },
    pebble: { label: 'Pebble' },
    slate: { label: 'Slate', aliases: ['slab'] },
    flint: { label: 'Flint' },
    call: {
      about: ['pays in full for first and half for second', 'one call per round'],
      aliases: ['bet on', 'back', 'predict', 'pick as winner'],
      icon: 'bid',
    },
  },
  view(s, ctx) {
    const { me, result } = ctx;
    const ended = over(s);
    const live = !ended && !result;
    const r: Round = ended ? s.done[s.done.length - 1] : s;
    const ranked = order(r);
    const mine = r.calls[me];
    const acting = live && ctx.myTurn;
    const small = ctx.room === 'watch';
    const forced = acting && mustCall(s);
    const canCall = acting && !s.calls[me];
    const fresh = s.last && (s.moves > 0 || s.calls.some(Boolean)) ? s.last : null;
    const before = !ended && !s.moves && s.done.length ? s.done[s.done.length - 1] : null;
    const recap = (p: (typeof s.done)[number]) =>
      `${NAMES[order(p)[0]]} won, ${NAMES[order(p)[1]]} second.`;

    const shapes: MiniShape[] = [{ path: trail(0, FINISH), line: 'soft', width: 6 }];
    const spots: MiniSpot[] = [];
    const moved = fresh && 'stone' in fresh && s.moves ? fresh : null;
    if (moved && live) shapes.push({ path: trail(moved.from, moved.to), line: 'hold', width: 6 });
    for (let k = 0; k <= FINISH; k++) {
      const x = xOf(k);
      const y = ground(rowOf(k));
      const held = r.at.includes(k);
      shapes.push({
        rect: [x - SW / 2 + 3, y - 3, SW - 6, 6, 3],
        fill: moved?.to === k && live ? 'hold' : held ? 'ink' : 'faint',
        ...(moved?.to === k && live ? { line: 'ink' as const, width: 1 } : {}),
      });
      if (held) continue;
      if (k === FINISH) shapes.push({ piece: { mark: 'flag' }, at: [x, y - 18], size: 34 });
      else {
        const d = leftward(k) ? -3 : 3;
        shapes.push({
          path: [x - d, y - 20, x + d, y - 15, x - d, y - 10],
          line: 'faint',
          width: 2,
        });
      }
    }
    TIERS.forEach((t, row) => {
      const now = live && rowOf(leader(r)) === row;
      const y = ground(row) - 14;
      shapes.push({ circle: [12, y, 11], fill: now ? 'ink' : 'soft' });
      shapes.push({ text: String(t.worth), at: [12, y], size: 12, fill: now ? 'paper' : 'muted' });
    });

    for (const k of ranked) {
      const on = backers(r, k);
      const x = xOf(r.at[k]);
      const y = ground(rowOf(r.at[k])) - 6 - (r.up[k] + 1) * SH;
      const box: [number, number, number, number] = [x - SW / 2, y + 1, SW, SH - 2];
      const fill: MiniPaint = on.length ? on[0] : 'paper';
      const won = ended && k === ranked[0];
      shapes.push({ rect: [...box, 6], fill, line: won ? 'hold' : 'ink', width: won ? 3 : 1.4 });
      if (on.length > 1) shapes.push({ rect: [x + 2, y + 2, SW / 2 - 4, SH - 4, 4], fill: on[1] });
      shapes.push({ text: NAMES[k], at: [x, y + SH / 2], size: 11 });
      const under = stackAt(r, r.at[k])[r.up[k] - 1];
      spots.push({
        id: IDS[k],
        r: box,
        label: NAMES[k],
        a11y: {
          label: `${NAMES[k]}, ${PLACES[placeOf(r, k)]} on step ${r.at[k]}`,
          about: [under !== undefined && `on top of ${NAMES[under]}`, ...called(r, k)],
          value: r.at[k],
        },
      });
    }
    if (live) {
      shapes.push({
        text: `Next: ${s.next.map(([k, d]) => `${NAMES[k]} +${d}`).join(', ')}`,
        at: [W / 2, H - 9],
        size: 12,
        fill: 'muted',
      });
    } else if (ended) {
      const p = s.done[s.done.length - 1];
      shapes.push({
        text: `${NAMES[ranked[0]]} wins. You get +${p.points[me]}`,
        at: [W / 2, H - 9],
        size: 13,
      });
    }

    const items: MiniChoice[] = [];
    const moves: MiniTap[] = [];
    const callMove = (k: number, to: string, menu: boolean): MiniTap => {
      const w = worthFor(r, k);
      const joins = backers(r, k)[0];
      return {
        to,
        move: ['call', k],
        label: menu ? `${NAMES[k]} (${PLACES[placeOf(r, k)]}) for ${w}` : undefined,
        a11y: {
          label: `Call ${NAMES[k]} to win`,
          thing: 'call',
          value: w,
          about: [
            `worth ${w} points`,
            `${NAMES[k]} is ${PLACES[placeOf(r, k)]}`,
            joins !== undefined && `joins {${joins}'s} call for ${JOIN} less`,
          ],
        },
      };
    };
    if (forced) {
      for (const k of open(r)) {
        items.push({ id: IDS[k], label: NAMES[k], value: worthFor(r, k) });
        moves.push(callMove(k, `go:${IDS[k]}`, false));
      }
    } else if (live) {
      s.offer.forEach(([k, d], i) => {
        const after = copy(r);
        const to = slide(after, k, d);
        const load = above(r, k);
        const under = stackAt(r, to);
        const top = load.length ? load[load.length - 1] : k;
        const ends = to === FINISH;
        const on = backers(r, k);
        items.push({
          id: IDS[k],
          label: `${NAMES[k]} +${d}`,
          seat: canCall ? undefined : on.includes(me) ? me : on[0],
        });
        if (!acting) return;
        const now = order(after);
        moves.push({
          to: `go:${IDS[k]}`,
          move: ['slide', i],
          a11y: {
            label: `Move ${NAMES[k]} ${steps(d)}`,
            icon: ends ? 'score' : 'move',
            value: d,
            about: [
              load.length > 0 && `carries ${list(load)}`,
              !ends && under.length > 0 && `lands on ${NAMES[under[under.length - 1]]}`,
              ends
                ? `ends the round, ${NAMES[top]} wins`
                : `${NAMES[top]} would be ${PLACES[placeOf(after, top)]}`,
              mine &&
                (ends
                  ? `you score ${earned({ ...after, calls: r.calls }, me)}`
                  : mine.stone !== top &&
                    `your ${NAMES[mine.stone]} would be ${PLACES[placeOf(after, mine.stone)]}`),
              !ends && !mine && now[0] !== top && `${NAMES[now[0]]} leads`,
            ],
          },
        });
      });
      if (canCall) {
        const can = open(r);
        items.push({ id: 'call', label: 'Call', main: true, a11y: 'Call a winner' });
        for (const k of can) moves.push(callMove(k, 'go:call', can.length > 1));
      }
    }

    const news = fresh ? tell(fresh) : before ? `${recap(before)} You +${before.points[me]}.` : '';
    const desk: MiniPart = {
      id: 'go',
      a11y: forced ? 'Stones to call' : 'Moves',
      choices: { items, cols: small ? 1 : forced ? 2 : 4, look: 'buttons' },
    };
    const scene: MiniPart = {
      a11y: 'Path',
      scene: { width: W, height: H, accent: 'stone', shapes, spots },
    };
    const standings: MiniPart = {
      a11y: 'Standings',
      stats: ranked.slice(0, 3).map((k, i) => ({
        label: PLACES[i],
        value: NAMES[k],
        tone: backers(r, k)[0],
        a11y: `${NAMES[k]} is ${PLACES[i]}`,
      })),
    };
    const ask = forced ? 'Call a winner now' : canCall ? 'Move or call' : 'Move a stone';
    const brief = forced
      ? 'Call now'
      : before && !fresh
        ? `${NAMES[order(before)[0]]} won`
        : canCall
          ? 'Move or call'
          : 'Move a stone';
    const roomy = s.calls.length > 2;
    return {
      prompt: result
        ? undefined
        : !roomy
          ? acting
            ? brief
            : ''
          : acting
            ? news
              ? `${news} ${ask}`
              : canCall
                ? 'Call a winner, or move a stone'
                : ask
            : news,
      parts: small ? [acting ? desk : standings] : live ? [scene, desk] : [scene],
      moves,
      sides: r.calls.map((c, seat) => ({
        seat,
        a11y: { about: [c ? `called ${NAMES[c.stone]} for ${c.worth}` : 'undecided'] },
      })),
      a11y: {
        label: (ended
          ? `${recap(s.done[s.done.length - 1])} You scored ${s.done[s.done.length - 1].points[me]}.`
          : `${roomy ? '' : `${news} `}${NAMES[ranked[0]]} leads on step ${leader(r)} of ${FINISH}. ${mine ? `You called ${NAMES[mine.stone]}, now ${PLACES[placeOf(r, mine.stone)]}.` : 'You have not called.'}`
        ).trim(),
        about: [
          live && s.rounds > 1 && `round ${s.done.length + 1} of ${s.rounds}`,
          `order: ${ranked.map((k) => NAMES[k]).join(', ')}`,
          live && `moves next turn: ${offers(s.next)}`,
          live && !mine && `a call is worth ${worth(r)} now`,
          live && 'the top stone of a stack is ahead',
        ],
      },
    };
  },
});
