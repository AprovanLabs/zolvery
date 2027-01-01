import { defineMini, type MiniPart, type MiniTap, type Move, miniGrid, type Sheet } from 'zolvery';
import { asks, type Cage, clashes, clue, type Op, type Puzzle, regions } from './cages';

const SAYS: Record<Op, string> = {
  '+': 'add up to',
  '-': 'differ by',
  '*': 'multiply to',
  '/': 'divide to',
  '': 'is',
};
const goal = (c: Cage) => `${c.cells.length} cells ${SAYS[c.op]} ${c.target}`;

export default defineMini<Puzzle & Sheet>({
  settings: { level: 'easy' },
  accent: 'sky',
  things: {
    put: { icon: 'number' },
    erase: { icon: 'discard' },
  },
  view(s, { result }) {
    const { size, cages, cells } = s;
    const groups = regions(s);
    const fixed = new Set(s.fixed ?? []);
    const wrong = new Set(s.wrong);
    const clash = result ? new Set<number>() : clashes(s, cells);
    const digits = Array.from({ length: size }, (_, k) => k + 1);
    const open = cells.flatMap((_, i) => (fixed.has(i) ? [] : [i]));
    const filled = open.filter((i) => cells[i]).length;
    const spot = (i: number) => `row ${Math.floor(i / size) + 1}, column ${(i % size) + 1}`;
    const others = (i: number) =>
      cages[groups[i]].cells.flatMap((j) => (j !== i && cells[j] ? [cells[j]] : []));

    const parts: MiniPart[] = [
      {
        ...miniGrid(
          size,
          size,
          (i) => {
            const v = cells[i];
            const cage = cages[groups[i]];
            const mine = !fixed.has(i);
            const bad = !result && (wrong.has(i) || clash.has(i));
            const rest = others(i);
            return {
              text: v ? String(v) : undefined,
              note: cage.cells[0] === i && cage.op ? clue(cage) : undefined,
              tint: !mine ? 'quiet' : result ? 'good' : bad ? 'bad' : undefined,
              a11y: {
                label: `Row ${spot(i).slice(4)}, ${v || 'empty'}`,
                about: mine
                  ? [
                      `group of ${goal(cage)}`,
                      rest.length > 0 && `with ${rest.join(' and ')}`,
                      wrong.has(i) ? 'wrong' : clash.has(i) && 'clashes',
                    ]
                  : ['fixed'],
              },
            };
          },
          { look: 'framed', regions: groups },
        ),
        a11y: 'Calcudoku grid',
      },
    ];

    const moves: MiniTap[] = [];
    if (!result) {
      parts.push({
        a11y: 'Numbers',
        keys: {
          layout: 'pad',
          bare: true,
          cols: size + 1,
          keys: [
            ...digits.map((d) =>
              cells.filter((v) => v === d).length >= size
                ? {
                    key: String(d),
                    tone: 'quiet' as const,
                    a11y: { about: [`all ${size} are placed`] },
                  }
                : String(d),
            ),
            { key: '×', a11y: 'Erase' },
          ],
        },
      });
      if (filled)
        moves.push({
          to: 'menu',
          label: 'Check',
          mark: 'check',
          move: ['check'],
          a11y: {
            label: 'Check my numbers',
            icon: 'yes',
            about: ['marks wrong numbers', 'counts as a hint'],
            aliases: ['check'],
          },
        });
      moves.push({
        to: 'menu',
        label: 'Hint',
        mark: 'star',
        move: ['hint'],
        a11y: {
          label: 'Take a hint',
          icon: 'choose',
          about: ['fills in or fixes one number'],
          aliases: ['hint', 'clue'],
        },
      });
      for (const i of open) {
        const v = cells[i];
        const ask = asks(cages[groups[i]]).replace(/\.$/, '');
        if (v)
          moves.push({
            from: i,
            to: 'keys:×',
            move: ['fill', [[i, 0]]],
            ask,
            a11y: { label: `Clear ${v} from ${spot(i)}`, thing: 'erase' },
          });
        for (const d of digits) {
          if (d === v) continue;
          const move: Move = ['fill', [[i, d]]];
          // Described from the key, so the cell's facts aren't read as a piece moving.
          moves.push({
            from: `keys:${d}`,
            to: i,
            move,
            ask: `Pick a cell for ${d}`,
            a11y: { label: `Put ${d} in ${spot(i)}`, thing: 'put', value: d },
          });
          moves.push({ from: i, to: `keys:${d}`, move, ask });
        }
      }
    }

    return {
      score: `${filled}/${open.length}`,
      prompt: result
        ? ''
        : wrong.size
          ? `${wrong.size} ${wrong.size === 1 ? 'number is' : 'numbers are'} wrong`
          : clash.size
            ? 'Something clashes. Look at the red cells'
            : filled === open.length
              ? 'Something is off'
              : `Use 1 to ${size} once in each row and column`,
      a11y: {
        label: result ? 'Every number is right' : `${filled} of ${open.length} numbers filled in`,
        about: result ? [] : ['the numbers in each group combine with its sign to make its target'],
      },
      parts,
      moves,
    };
  },
});
