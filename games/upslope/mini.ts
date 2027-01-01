import { defineMini, type MiniCell, type MiniPart, type MiniTap, miniGrid } from 'zolvery';
import { choices, gain, HEIGHT, left, STACKS, type State, step, TILES, top } from './rules';

const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const need = (from: number) =>
  from === 0 ? 'any tile scores' : from === 10 ? 'must step down next' : `scores above ${from}`;

export default defineMini<State>({
  watch: 6,
  order: 15,
  scored: true,
  accent: 'leaf',
  things: {
    climb: { icon: 'score', aliases: ['climb', 'score', 'go up'] },
    drop: { icon: 'down', aliases: ['step down', 'drop', 'start over', 'reset'] },
  },
  view(s, { me, myTurn, result, watching }) {
    const them = 1 - me;
    const who = watching ? s.turn : me;
    const from = step(s, who);
    const rest = left(s);
    const prev = 1 - s.turn;
    const trail = s.taken[prev];
    const was = top(trail);
    const news = !was
      ? ''
      : gain(was, trail[trail.length - 2] ?? 0)
        ? `{${prev}} scored ${was}`
        : `{${prev}} took ${was} for nothing`;

    const climb = (seat: number): MiniPart => {
      const at = step(s, seat);
      return {
        id: seat === me ? 'mine' : 'theirs',
        optional: true,
        a11y: `{${seat}'s} climb`,
        stats: [
          {
            label: watching ? 'Last tile' : seat === me ? 'Your last' : 'Their last',
            value: at || '–',
            tone: seat,
            mark: 'dot',
            a11y: {
              label: at ? `{${seat}'s} last tile is ${at}` : `{${seat}} took no tile yet`,
              about: [
                !result && need(at),
                s.taken[seat].length > 1 && `taken so far: ${s.taken[seat].join(', ')}`,
              ],
            },
          },
        ],
      };
    };

    const cell = (_: number, row: number, col: number): MiniCell => {
      const st = s.stacks[col];
      const up = HEIGHT - 1 - row;
      const t = st[up];
      if (!t) return { off: true };
      if (up < st.length - 1)
        return { text: String(t), faint: true, a11y: `${t}, under the top of stack ${col + 1}` };
      const g = gain(t, from);
      const below = st.slice(0, -1).reverse();
      return {
        text: String(t),
        tint: myTurn && g ? 'accent' : undefined,
        last: !myTurn && s.last === col,
        a11y: {
          label: `Stack ${col + 1}, ${t} on top`,
          value: t,
          about: [
            myTurn && (g ? `scores ${g}` : 'scores nothing'),
            below.length ? `below: ${below.join(', ')}` : 'last tile in this stack',
          ],
        },
      };
    };

    const moves = choices(s).flatMap((col): MiniTap[] => {
      const st = s.stacks[col];
      const t = top(st);
      const g = gain(t, from);
      const below = st.slice(0, -1).reverse();
      const more = rest > 2;
      const a11y = {
        label: `Take ${t} from stack ${col + 1}`,
        thing: g ? 'climb' : 'drop',
        value: g,
        about: [
          g ? `scores ${pts(g)}` : 'scores nothing',
          more
            ? t === 10
              ? 'nothing is higher next'
              : `next tile must beat ${t}`
            : 'your last tile',
          below.length > 0 &&
            rest > 1 &&
            `uncovers ${below[0]}${gain(below[0], step(s, them)) ? `, which scores for {${them}}` : ''}`,
          below.length > 1 && `then ${below.slice(1).join(', ')}`,
        ],
      };
      return st.map((_, up) => ({
        to: (HEIGHT - 1 - up) * STACKS + col,
        move: ['take', col] as [string, number],
        a11y,
      }));
    });

    if (!rest) {
      const each = TILES / 2;
      return {
        a11y: 'Every tile is taken',
        parts: [
          {
            a11y: 'Tiles taken',
            ...miniGrid(
              4,
              each / 2,
              (i) => {
                const seat = i < each ? them : me;
                const k = i % each;
                const t = s.taken[seat][k];
                const g = gain(t, s.taken[seat][k - 1] ?? 0);
                return {
                  text: String(t),
                  tint: g ? seat : undefined,
                  faint: !g,
                  a11y: `{${seat}} took ${t}, ${g ? `scored ${g}` : 'no points'}`,
                };
              },
              { look: 'tiles', wide: 1.2 },
            ),
          },
        ],
      };
    }

    const any = choices(s).some((c) => gain(top(s.stacks[c]), from) > 0);
    return {
      prompt: result
        ? ''
        : !myTurn
          ? news
          : !from
            ? 'Take any top tile'
            : any
              ? `Take a tile above ${from} to score`
              : 'Nothing higher. Step down',
      a11y: {
        label: `${rest} tile${rest === 1 ? '' : 's'} left. {${who}'s} climb: ${need(from)}`,
        about: [myTurn && news, `{${1 - who}'s} climb: ${need(step(s, 1 - who))}`],
      },
      parts: [
        climb(them),
        { a11y: 'Stacks', ...miniGrid(HEIGHT, STACKS, cell, { look: 'tiles', wide: 1.2 }) },
        climb(me),
      ],
      moves,
    };
  },
});
