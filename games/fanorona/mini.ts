import { defineMini, type MiniPart, type MiniPlace, type MiniTap, miniPlaces } from 'zolvery';
import { apply, legal, type Play, QUIET_LIMIT, type State, type Step, shape } from './board';

const places = (cols: number) => {
  const { g } = shape(cols);
  return miniPlaces(
    cols,
    5,
    g.cells.map((i) => [g.col(i), g.row(i)]),
  );
};
const PLACES = { 5: places(5), 9: places(9) } as Record<number, ReturnType<typeof places>>;
const pieces = (n: number) => (n === 1 ? '1 piece' : `${n} pieces`);

export default defineMini<State>({
  scored: true,
  accent: 'stone',
  lines: 0,
  watch: false,
  things: {
    piece: { label: 'piece', aliases: ['stone', 'counter', 'man'] },
    approach: {
      about: ['captures by moving toward them'],
      aliases: ['approach', 'toward', 'ahead', 'forward', 'take'],
      icon: 'attack',
    },
    withdraw: {
      about: ['captures by moving away from them'],
      aliases: ['withdraw', 'withdrawal', 'pull back', 'away', 'behind', 'take'],
      icon: 'attack',
    },
    stop: { aliases: ['stop', 'done', 'finish'], icon: 'pass' },
  },
  view(s, { me, myTurn, result }) {
    const { cols, board, turn, chain, path, taken, quiet, over } = s;
    const sh = shape(cols);
    const { g } = sh;
    const live = !result && !over;
    const open = live && myTurn ? legal(sh, board, turn, chain) : [];
    const hunting = !!open[0]?.take;
    const hunters = new Set(hunting ? open.map((m) => m.from) : []);
    const prey = new Set(chain ? open.flatMap((m) => m.taken) : []);
    const prev = chain ? turn : 1 - turn;
    const end = path[path.length - 1];
    const won = over === 'taken' || over === 'stuck';

    const cells = board.map((p, i): MiniPlace => {
      const ready = hunters.has(i);
      const target = prey.has(i);
      return {
        label: p ? `${g.name(i)}, {${p - 1}'s} piece` : g.name(i),
        tint: ready ? 'hold' : target ? 'bad' : undefined,
        last: live && !chain && !ready && path.includes(i),
        won: won && p === 2 - turn,
        piece: p
          ? {
              seat: p - 1,
              a11y: {
                thing: 'piece',
                about: [ready && 'can capture', target && 'can be captured'],
              },
            }
          : undefined,
      };
    });

    const theirs = board.filter((p) => p === 2 - me).length;
    const moves = open.map((m): MiniTap => {
      const { from, to, take } = m;
      const move: [string, Step] = ['step', { from, to, take }];
      const go = `${g.name(from)} to ${g.name(to)}`;
      if (!take) return { from, to, move, ask: 'Where to?', a11y: `Move ${go}` };
      const n = m.taken.length;
      const b = apply(board.slice(), m);
      const more = legal(sh, b, me, { path: [...(chain?.path ?? [from]), to], dir: m.dir }).length;
      const wins = n === theirs || (!more && !legal(sh, b, 1 - me).length);
      const both = open.some((o: Play) => o !== m && o.from === from && o.to === to);
      const taps = chain ? [to] : [from, to];
      if (both) taps.push(m.taken[0]);
      const first = g.name(m.taken[0]);
      const what = n === 1 ? first : `${n} pieces from ${first}`;
      return {
        path: taps,
        move,
        ask: both ? 'Move, then take' : 'Where to?',
        a11y: {
          label: chain
            ? `Capture ${what}, moving to ${g.name(to)}`
            : `Capture ${what} by moving ${go}`,
          thing: take === 'a' ? 'approach' : 'withdraw',
          value: n,
          about: [
            wins && 'wins the game',
            !wins && `leaves them ${pieces(theirs - n)}`,
            more > 0 && 'can keep capturing',
          ],
        },
      };
    });

    const parts: MiniPart[] = [
      {
        a11y: 'Board',
        track: {
          places: PLACES[cols],
          cells,
          links: g.links,
          look: 'dots',
          flip: me === 1,
          upright: true,
        },
      },
    ];
    const chaining = !!chain && open.length > 0;
    if (live)
      parts.push({
        id: 'turn',
        choices: {
          look: 'chips',
          items: [{ id: 'stop', label: 'End turn', main: chaining }],
        },
      });
    if (chaining) {
      moves.push({
        to: 'turn:stop',
        move: ['stop'],
        a11y: {
          label: 'End turn',
          thing: 'stop',
          about: [`${pieces(taken.length)} captured this turn`],
        },
      });
    }

    const left = QUIET_LIMIT - quiet;
    let prompt = '';
    if (open.length) {
      if (chain) prompt = 'Keep going?';
      else if (left <= 10) prompt = `Draw in ${left}`;
      else if (hunting) prompt = 'Must capture';
      else prompt = taken.length ? `Lost ${taken.length}` : 'Move a piece';
    }
    const ending =
      over === 'taken'
        ? 'Every piece is captured.'
        : over === 'stuck'
          ? `{${turn}} {${turn}:have|has} no moves left.`
          : over === 'quiet'
            ? 'No capture for 20 moves each.'
            : over === 'repeat'
              ? 'The same position came up three times.'
              : '';
    const news = !path.length
      ? 'Capture by moving toward or away from a line of pieces.'
      : taken.length
        ? `{${prev}} captured ${pieces(taken.length)} and ended on ${g.name(end)}.`
        : `{${prev}} moved from ${g.name(path[0])} to ${g.name(end)}.`;
    return {
      prompt: live ? prompt : undefined,
      parts,
      moves,
      a11y: {
        label:
          ending ||
          (chain
            ? `{${prev}} captured ${pieces(taken.length)} so far and can keep capturing from ${g.name(end)}.`
            : news),
        about: [
          hunting && !chain && 'you must capture',
          live &&
            left <= 10 &&
            `draw after ${left} more ${left === 1 ? 'move' : 'moves'} without a capture`,
        ],
      },
    };
  },
});
