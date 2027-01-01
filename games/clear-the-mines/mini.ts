import { defineMini, type MiniCell, type MiniMove, miniGrid } from 'zolvery';
import { COVERED, MINE, type Seen, STRIKES, shapeOf, sure } from './field';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default defineMini<Seen>({
  accent: 'sand',
  settings: { level: 'easy' },
  lines: 0,
  art: {
    mine: [
      { d: 'M50 10V90M10 50H90M22 22L78 78M78 22L22 78', stroke: 9 },
      { circle: [50, 50, 27] },
      { circle: [41, 41, 7], paint: 'detail' },
    ],
  },
  things: {
    mine: { label: 'mine', aliases: ['bomb'] },
    covered: { label: 'covered', about: ['not uncovered yet'], aliases: ['hidden', 'unopened'] },
    clear: { label: 'clear', about: ['no mines around it'] },
    flagged: { label: 'flagged', about: ['marked as a mine'], aliases: ['flag'] },
    count: { label: 'mine count', aliases: ['number'] },
    dig: { icon: 'choose', aliases: ['dig', 'reveal', 'open', 'clear'] },
    mark: { icon: 'place', aliases: ['mark', 'plant a flag'] },
    unmark: { icon: 'undo', aliases: ['unflag', 'remove flag'] },
    chord: { icon: 'choose', aliases: ['chord', 'clear around'] },
    hint: { icon: 'choose', about: ['uncovers one safe square for you'], aliases: ['help'] },
  },
  view(s, { result }) {
    const g = shapeOf(s.rows, s.cols);
    const won = !!result?.winners.length;
    const safe = g.size - s.total;
    const found = s.seen.filter((v) => v >= 0 && v !== MINE).length;
    const lives = STRIKES - s.hits;
    const flags = s.flags.filter(Boolean).length;
    const where = (i: number) => `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    const marked = (i: number) =>
      g.around[i].filter((j) => s.flags[j] || s.seen[j] === MINE).length;
    const shut = (i: number) =>
      g.around[i].filter((j) => s.seen[j] === COVERED && !s.flags[j]).length;

    const cell = (i: number): MiniCell => {
      const v = s.seen[i];
      if (v === MINE)
        return s.flags[i]
          ? {
              piece: {
                art: 'mine',
                tone: 'dark',
                a11y: { label: 'mine', about: ['you flagged it'] },
              },
            }
          : {
              tint: 'bad',
              piece: {
                art: 'mine',
                tone: 'dark',
                a11y: { label: 'mine', about: [result && !won ? 'revealed' : 'you hit it'] },
              },
            };
      if (v === COVERED)
        return s.flags[i] || won
          ? { tint: 'accent', won, piece: { mark: 'flag', a11y: { thing: 'flagged' } } }
          : { tint: 'accent', a11y: { thing: 'covered' } };
      if (!v) return { a11y: { thing: 'clear' } };
      const m = marked(i);
      const left = shut(i);
      return {
        text: String(v),
        faint: !left && !result,
        last: !result && i === s.last,
        a11y: {
          thing: 'count',
          about: [
            m > 0 && `${m} marked`,
            left > 0 && `${plural(left, 'covered square')} around it`,
          ],
        },
      };
    };

    const moves: MiniMove[] = [];
    for (const i of g.cells) {
      const v = s.seen[i];
      if (v === COVERED) {
        if (!s.flags[i]) {
          const near = g.around[i]
            .filter((j) => s.seen[j] > 0 && s.seen[j] !== MINE)
            .map((j) => s.seen[j]);
          moves.push({
            to: i,
            tool: 'dig',
            move: ['dig', [i]],
            a11y: {
              label: `Uncover ${where(i)}`,
              thing: 'dig',
              about: [near.length > 0 && `touches ${near.join(', ')}`],
            },
          });
        }
        moves.push({
          to: i,
          tool: 'flag',
          move: ['flag', [[i, s.flags[i] ? 0 : 1]]],
          a11y: s.flags[i]
            ? { label: `Take the flag off ${where(i)}`, thing: 'unmark' }
            : { label: `Flag ${where(i)}`, thing: 'mark' },
        });
      } else if (v > 0 && v !== MINE && marked(i) === v && shut(i)) {
        moves.push({
          to: i,
          move: ['dig', [i]],
          a11y: {
            label: `Uncover around ${where(i)}`,
            thing: 'chord',
            about: [`opens ${plural(shut(i), 'square')}`],
          },
        });
      }
    }
    // The hint fails on a flagged square, so it waits until that flag is off.
    const known = result ? -1 : (sure(s.rows, s.cols, s.seen, s.total)[0] ?? -1);
    const help = !result && (known >= 0 ? !s.flags[known] : !flags);
    // A new name after each hint hands the next tap back to uncovering.
    const hint = `hint${s.hints}`;
    if (help)
      for (const i of g.cells)
        if (s.seen[i] === COVERED)
          moves.push({
            to: i,
            tool: hint,
            move: ['hint'],
            a11y: { label: 'Get a hint', thing: 'hint' },
          });
    const struck = s.last >= 0 && s.seen[s.last] === MINE;
    return {
      hints: s.hints || s.hits,
      score: `${found}/${safe}`,
      prompt: result
        ? ''
        : struck
          ? `Mine! ${plural(lives, 'chance')} left`
          : `${plural(lives, 'chance')} left`,
      a11y: {
        label: `${found} of ${safe} safe squares cleared. ${plural(s.total, 'mine')}, ${flags} flagged. ${plural(lives, 'chance')} left`,
        about: [
          struck && 'that was a mine',
          !result && 'each number counts the mines touching it',
          !result && 'you never need to guess',
        ],
      },
      parts: [
        { a11y: 'Minefield', ...miniGrid(s.rows, s.cols, cell) },
        ...(result
          ? []
          : [
              {
                id: 'tools',
                a11y: 'Tapping',
                choices: {
                  tool: true,
                  look: 'chips' as const,
                  cols: 3,
                  items: [
                    { id: 'dig', label: 'Uncover' },
                    { id: 'flag', label: 'Flag', mark: 'flag' as const },
                    {
                      id: hint,
                      label: 'Hint',
                      off: !help,
                      a11y: { thing: 'hint', about: ['then tap any covered square'] },
                    },
                  ],
                },
              },
            ]),
      ],
      moves,
    };
  },
});
