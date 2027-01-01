import { defineMini, MINI_INPUT, type MiniCell } from 'zolvery';
import { count, cracked, type Guess, LENGTH, ruledOut, TRIES } from './code';

const said = (g: Guess, i: number) =>
  `Guess ${i + 1}: ${g.code.split('').join(' ')}, ${count(g.bulls, 'bull')}, ${count(g.cows, 'cow')}`;

export default defineMini<{ guesses: Guess[]; secret: string | null }>({
  order: 8,
  accent: 'clay',
  things: {
    bull: { about: ['right digit in the right place'], aliases: ['exact'] },
    cow: { about: ['right digit in another place'], aliases: ['misplaced'] },
  },
  view({ guesses, secret }, { result }) {
    const out = ruledOut(guesses);
    const last = guesses[guesses.length - 1];
    // The latest guesses, each followed by its bulls and cows.
    const rows = result ? 4 : 2;
    const from = Math.max(0, guesses.length - rows);
    const cells: (MiniCell | null)[] = [];
    for (let i = from; i < from + rows; i++) {
      const g = guesses[i];
      if (!g) cells.push(null, null, null);
      else
        cells.push(
          { text: g.code, won: g.bulls === LENGTH, a11y: said(g, i) },
          {
            text: String(g.bulls),
            tint: g.bulls ? 'good' : 'quiet',
            faint: !g.bulls,
            a11y: { label: count(g.bulls, 'bull'), thing: 'bull' },
          },
          {
            text: String(g.cows),
            tint: g.cows ? 'accent' : 'quiet',
            faint: !g.cows,
            a11y: { label: count(g.cows, 'cow'), thing: 'cow' },
          },
        );
    }
    const earlier = guesses.slice(Math.max(0, from - 3), from).map(said);
    return {
      score: `${guesses.length}/${TRIES}`,
      a11y: {
        label: `${count(TRIES - guesses.length, 'guess')} left`,
        about: [
          'a bull is a right digit in the right place',
          'a cow is a right digit in another place',
        ],
      },
      prompt: result
        ? cracked(guesses)
          ? `You cracked ${secret}`
          : `The code was ${secret}`
        : !last
          ? 'Guess four different digits'
          : guesses.length === TRIES - 1
            ? 'Last guess'
            : `${count(last.bulls, 'bull')}, ${count(last.cows, 'cow')}`,
      parts: [
        {
          a11y: { label: 'Latest guesses', about: earlier },
          grid: { rows, cols: 3, wide: 2.6, cells, clues: { top: ['Code', 'Bulls', 'Cows'] } },
        },
        ...(result
          ? []
          : [
              {
                a11y: 'Digits',
                keys: {
                  layout: 'digits' as const,
                  keys: [...'1234567890'].map((key) =>
                    out.has(key)
                      ? {
                          key,
                          tone: 'quiet' as const,
                          a11y: { about: ['not in the code'] },
                        }
                      : { key },
                  ),
                },
              },
            ]),
      ],
      moves: [
        {
          enter: {
            length: LENGTH,
            once: true,
            move: ['guess', MINI_INPUT],
            label: 'Guess',
            a11y: {
              label: 'Guess a code of four different digits',
              aliases: ['code'],
              icon: 'number',
            },
          },
        },
      ],
    };
  },
});
