import { defineMini, type MiniTap, miniGrid, miniSteps, type Steps } from 'zolvery';
import {
  after,
  apply,
  cardOf,
  type Deal,
  follows,
  fromOf,
  leftOf,
  links,
  moves,
  nameOf,
  rightOf,
  type Step,
  short,
  takes,
  toOf,
  total,
  wants,
} from './maze';

export default defineMini<Deal & Steps<Step>>({
  accent: 'sea',
  watch: false,
  things: {
    gap: {
      label: 'gap',
      aliases: ['space', 'empty space', 'hole'],
      about: ['takes the next card after its left neighbor or the one before its right'],
    },
    ace: { about: ['any ace can follow the highest card', 'nothing goes in front of an ace'] },
  },
  view(s, { result }) {
    const b = after(s, s.steps);
    const n = s.steps.length;
    const got = links(s, b);
    const most = total(s) - 1;
    const said = (d: Deal, c: number) => nameOf(d, c).toLowerCase();
    const at = (i: number) => `row ${Math.floor(i / s.cols) + 1}, column ${(i % s.cols) + 1}`;
    const open = result ? [] : moves(s, b);
    const taps: MiniTap[] = open.map((m) => {
      const from = fromOf(m);
      const to = toOf(m);
      const c = b[from];
      const l = b[leftOf(b, to)];
      const r = b[rightOf(b, to)];
      const beside =
        l >= 0 && follows(s.ranks, l, c) ? `after the ${said(s, l)}` : `before the ${said(s, r)}`;
      const gain = links(s, apply(b, m)) - got;
      return {
        from,
        to,
        move: ['step', [[n, [m]]]],
        ask: `Where should the ${short(s, c)} go?`,
        a11y: {
          label: `Move the ${said(s, c)} ${beside}`,
          aliases: [`${said(s, c)} to ${at(to)}`].filter((t) => t.length <= 40),
          icon: 'move',
          thing: c % s.ranks === 0 ? 'ace' : undefined,
          about: [
            `goes to ${at(to)}`,
            got + gain === most
              ? 'solves the deal'
              : gain > 0
                ? `${got + gain} of ${most} links in order`
                : gain < 0 && `breaks a link, ${got + gain} of ${most} left`,
          ],
        },
      };
    });
    return {
      score: `${got}/${most}`,
      prompt: result
        ? 'Every suit is in order'
        : open.length
          ? `Put each suit in order, A to ${s.ranks}`
          : 'No moves left. Undo and try again',
      a11y: {
        label: result
          ? `Solved in ${n} moves`
          : `${got} of ${most} links in order after ${n} move${n === 1 ? '' : 's'}`,
        about: [
          !result && !open.length && 'no moves are left',
          `each suit runs from ace to ${s.ranks}, in any order of suits`,
          'each row carries on at the start of the next, and the last row leads back to the first',
        ],
      },
      parts: [
        {
          a11y: 'Grid of cards',
          ...miniGrid(
            b.length / s.cols,
            s.cols,
            (i) => {
              if (b[i] >= 0)
                return {
                  card: cardOf(s, b[i]),
                  last: !result && n > 0 && toOf(s.steps[n - 1]) === i,
                };
              const { any, cards } = takes(s, b, i);
              const text = any ? 'A' : cards[0] !== undefined ? short(s, cards[0]) : undefined;
              return {
                tint: 'quiet',
                text: result || s.level === 'hard' ? undefined : text,
                faint: true,
                a11y: result
                  ? 'Gap'
                  : { label: 'Gap', thing: 'gap', about: [wants(s, b, i, said).toLowerCase()] },
              };
            },
            { wide: 0.8 },
          ),
        },
      ],
      moves: taps,
      ...miniSteps(s, {
        reset: true,
        says: { undo: 'Undo the last move', hint: 'Get a hint' },
      }),
    };
  },
});
