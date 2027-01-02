import {
  defineMini,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  type Move,
  miniGrid,
  miniSteps,
  type Steps,
} from 'zolvery';
import {
  COUNT,
  calc,
  cleared,
  OPS,
  type Op,
  PER,
  type Puzzle,
  places,
  ROUNDS,
  roundOf,
  SIGN,
  type Step,
  stepsIn,
  written,
} from './sums';

const ID: Record<Op, string> = { '+': 'add', '-': 'subtract', '*': 'multiply', '/': 'divide' };
const SAYS: Record<Op, string> = { '+': 'plus', '-': 'minus', '*': 'times', '/': 'divided by' };
const DOES: Record<Op, (x: number, y: number) => string> = {
  '+': (x, y) => `Add ${x} and ${y}`,
  '-': (x, y) => `Subtract ${y} from ${x}`,
  '*': (x, y) => `Multiply ${x} by ${y}`,
  '/': (x, y) => `Divide ${x} by ${y}`,
};

const spoken = (t: string) =>
  OPS.reduce((o, op) => o.split(SIGN[op]).join(SAYS[op]), t).replace('=', 'equals');

/** Lines of working, one under another. */
function working(lines: string[], rows: number, tall: number, size: number) {
  const shapes: MiniShape[] = [];
  const spots: MiniSpot[] = [];
  for (let k = 0; k < rows; k++) {
    const y = k * tall;
    const line = lines[k];
    shapes.push({ rect: [4, y + 3, 272, tall - 6, 8], fill: line ? 'tint' : 'soft' });
    if (!line) continue;
    shapes.push({ text: line, at: [140, y + tall / 2], size });
    spots.push({ r: [4, y + 3, 272, tall - 6], label: line, a11y: spoken(line) });
  }
  return { width: 280, height: rows * tall, accent: 'clay' as const, shapes, spots };
}

export default defineMini<Puzzle & Steps<Step>>({
  watch: 8,
  settings: { level: 'easy' },
  accent: 'clay',
  things: {
    add: { label: 'add', icon: 'number', aliases: ['plus', 'sum'] },
    subtract: { label: 'subtract', icon: 'number', aliases: ['minus', 'take away'] },
    multiply: { label: 'multiply', icon: 'number', aliases: ['times'] },
    divide: { label: 'divide', icon: 'number', aliases: ['divided by', 'split'] },
  },
  view(s, { result }) {
    const got = cleared(s);
    const score = `${got}/${ROUNDS}`;
    if (result) {
      const answers = s.rounds
        .slice(0, got)
        .map((x, k) => `${written(x.numbers, stepsIn(s, k)).text.find(Boolean)} = ${x.target}`);
      return {
        score,
        prompt: '',
        a11y: { label: `${got} of ${ROUNDS} targets reached`, about: answers.map(spoken) },
        parts: [{ a11y: 'Your answers', scene: working(answers, ROUNDS, 50, 18) }],
      };
    }

    const r = roundOf(s);
    const { numbers, target } = s.rounds[r];
    const mine = stepsIn(s, r);
    const at = places(numbers, mine);
    const { lines, text } = written(numbers, mine);
    const full = mine.length === PER;
    const left = at.filter(Boolean);

    // Two equal numbers make the same sum, so either one plays the same move.
    const seen = new Map<string, Move>();
    const moves: MiniTap[] = [];
    const back: MiniTap[] = [];
    if (!full)
      for (let a = 0; a < COUNT; a++)
        for (let b = a + 1; b < COUNT; b++) {
          if (!at[a] || !at[b]) continue;
          for (const op of OPS) {
            // The larger number goes first, whichever was picked first.
            const [x, y] = calc(at[a], op, at[b]) ? [a, b] : [b, a];
            const v = calc(at[x], op, at[y]);
            if (!v) continue;
            const key = `${Math.max(at[x], at[y])}${op}${Math.min(at[x], at[y])}`;
            const move: Move = seen.get(key) ?? ['step', [[s.steps.length, [[x, op, y]]]]];
            seen.set(key, move);
            const rest = at.filter((n, i) => n && i !== a && i !== b);
            const one = (p: number, q: number): MiniTap => ({
              path: [p, q],
              move,
              label: `${at[x]} ${SIGN[op]} ${at[y]} = ${v}`,
              unmarked: true,
              ask: [`Pick a number to combine with ${at[p]}`, `Which sum gets you to ${target}?`],
              a11y: {
                label: DOES[op](at[x], at[y]),
                thing: ID[op],
                value: v,
                about: [
                  `makes ${v}`,
                  rest.length
                    ? `leaves ${[v, ...rest].join(', ')}`
                    : v === target
                      ? 'hits the target'
                      : `misses ${target}`,
                ],
              },
            });
            moves.push(one(a, b));
            back.push(one(b, a));
          }
        }
    return {
      score,
      prompt: full
        ? `That makes ${left[0]}. Undo and try again`
        : mine.length
          ? `${lines[lines.length - 1]}. Keep going`
          : r > 0
            ? `${s.rounds[r - 1].target} done. Now make ${target}`
            : 'Tap two numbers to combine them',
      a11y: {
        label: full
          ? `Target ${r + 1} of ${ROUNDS} is ${target}, and you made ${left[0]}. Undo a step`
          : `Target ${r + 1} of ${ROUNDS}: make ${target} from ${left.join(', ')}`,
        about: mine.length
          ? lines.map(spoken)
          : ['use all four numbers', 'every answer must be a whole number above zero'],
      },
      parts: [
        {
          a11y: 'Goal',
          stats: [{ label: 'Target', value: target, look: 'prize', tone: 'accent' }],
        },
        {
          ...miniGrid(
            1,
            COUNT,
            (i) => {
              const v = at[i];
              if (!v) return { off: true };
              const made = text[i] !== String(numbers[i]);
              return {
                text: String(v),
                tint: made ? 'accent' : undefined,
                alert: full,
                a11y: { label: String(v), about: [made && `made from ${spoken(text[i])}`] },
              };
            },
            { accent: 'clay' },
          ),
          a11y: 'Numbers',
        },
        {
          id: 'back',
          a11y: 'Controls',
          choices: {
            cols: 3,
            most: 3,
            look: 'chips',
            items: [
              { id: 'undo', label: 'Undo' },
              { id: 'clear', label: 'Clear' },
              { id: 'hint', label: 'Hint' },
            ],
          },
        },
      ],
      moves: moves.concat(back),
      ...miniSteps(s, {
        from: r * PER,
        at: { undo: 'back:undo', clear: 'back:clear', hint: 'back:hint' },
        says: {
          undo: {
            label: 'Undo the last step',
            about: [mine.length > 0 && spoken(lines[lines.length - 1])],
          },
          clear: {
            label: 'Start this target over',
            aliases: ['clear', 'reset'],
            caution: 'Clears this target',
          },
        },
      }),
    };
  },
});
