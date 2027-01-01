import { defineMini, MINI_INPUT, type MiniCell, type MiniMove } from 'zolvery';
import { counted, FAMILIES, HOW, ruleOf, sayRule } from './grammar';
import { HINTS, hintWords, partsFor, type Seen, TESTS, TRIES } from './rules';

const said = (dice: number[], score: number | null) =>
  `${dice.join(' ')} ${score === null ? 'scores what?' : `scores ${score}`}`;

function row(
  dice: number[],
  score: number | null,
  lit: boolean[] | null,
  mine = false,
): MiniCell[] {
  return [
    ...dice.map(
      (v, i): MiniCell => ({
        text: String(v),
        ...(lit ? (lit[i] ? { tint: 'hold' as const } : { faint: true }) : {}),
        a11y: {
          label: `Die ${i + 1}: ${v}`,
          about: [lit && (lit[i] ? 'counts' : "doesn't count")],
        },
      }),
    ),
    {
      text: score === null ? '?' : String(score),
      tint: score === null ? 'hold' : mine ? 'good' : 'accent',
      a11y: { label: `Row ${said(dice, score)}`, ...(score === null ? {} : { value: score }) },
    },
  ];
}

export default defineMini<Seen>({
  accent: 'sea',
  lines: 2,
  watch: false,
  things: {
    hint: { aliases: ['clue', 'help'], about: ['counts against your result'] },
  },
  view(v, { result, room }) {
    const rule = v.rule ? ruleOf(v.rule)! : null;
    const grid = (cells: MiniCell[], about: string[]) => ({
      a11y: { label: 'Rows of dice and their scores', about: about.slice(0, 5) },
      grid: { rows: cells.length / 6, cols: 6, wide: 1.4, look: 'tiles' as const, cells },
    });
    const score = `${v.done}/${TESTS}`;
    if (rule || result) {
      const rows = [...v.shown.slice(0, room === 'wide' ? 2 : 4), ...v.tests];
      const cells = rows.flatMap((x, i) =>
        row(
          x.dice,
          x.score,
          rule ? counted(rule.which, x.dice) : null,
          i >= rows.length - TESTS && i - (rows.length - TESTS) < v.done,
        ),
      );
      const text = rule ? sayRule(rule) : 'The puzzle ended early';
      return { score, prompt: text, a11y: text, parts: [grid(cells, [])] };
    }
    const now = v.tests[v.done];
    const cells = [
      ...v.shown.flatMap((x, i) => row(x.dice, x.score, v.lit?.row === i ? v.lit.dice : null)),
      ...row(now.dice, null, null),
    ];
    const left = TRIES - v.misses;
    const { hows, families } = partsFor(v.level);
    const ways = hows.length > 2 ? 'adds, counts, or takes a gap' : 'adds or counts';
    const prompt =
      v.last === 'miss'
        ? `Not ${v.tried[v.tried.length - 1]}. ${left} ${left === 1 ? 'try' : 'tries'} left`
        : v.last === 'hint'
          ? hintWords(v)
          : v.last === 'right'
            ? `${v.tests[v.done - 1].score} is right. Score the next row`
            : `Find the rule. It ${ways} some dice`;
    const moves: MiniMove[] = [];
    const scores = v.shown.map((x) => x.score).sort((a, b) => a - b);
    if (v.hints < HINTS)
      moves.push({
        to: 'menu',
        label: 'Hint',
        move: ['hint'],
        a11y: { label: 'Get a hint', thing: 'hint', caution: 'Hints count against your result' },
      });
    return {
      score,
      prompt,
      a11y: {
        label: `Row ${v.done + 1} of ${TESTS}: ${now.dice.join(' ')}. Examples: ${v.shown.map((x) => said(x.dice, x.score)).join('; ')}`,
        about: [
          v.hints > 0 && hintWords(v),
          v.lit &&
            `in example ${v.lit.row + 1} these count: ${v.shown[v.lit.row].dice.filter((_, i) => v.lit!.dice[i]).join(' ')}`,
          ...hows.slice(0, v.hints ? 2 : 3).map((h) => `${HOW[h].name}: ${HOW[h].about}`),
        ],
      },
      parts: [
        grid(cells, [
          `rules look at: ${families.map((f) => FAMILIES[f.family].name.toLowerCase()).join(', ')}`,
        ]),
        {
          a11y: 'Your score',
          choices: {
            range: {
              min: 0,
              max: 24,
              start: scores[Math.floor(scores.length / 2)],
              label: 'Score {n}',
              move: ['guess', MINI_INPUT],
              a11y: {
                label: `Score the row ${now.dice.join(' ')}`,
                icon: 'number',
                about: [
                  `${left} tries left`,
                  v.tried.length > 0 && `already tried ${v.tried.join(' and ')}`,
                ],
              },
            },
          },
        },
      ],
      moves,
    };
  },
});
