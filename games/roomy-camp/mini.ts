import { defineMini, type MiniA11y, type MiniTap, miniGrid, miniSheet, type Sheet } from 'zolvery';
import { type Camp, CROSS, counts, faults, shapeOf, TENT, tentsOf } from './camp';

export default defineMini<Camp & Sheet>({
  settings: { level: 'easy' },
  accent: 'clay',
  art: {
    tent: [
      { d: 'M40 8L50 20L60 8', stroke: 5 },
      { d: 'M50 20L92 86H8Z' },
      { d: 'M50 52L66 86H34Z', paint: 'detail' },
    ],
    tree: [{ rect: [44, 70, 12, 22, 2] }, { d: 'M50 8L74 40H63L84 74H16L37 40H26Z' }],
  },
  things: {
    tent: { label: 'tent', aliases: ['camp'] },
    tree: { label: 'tree', about: ['needs one tent beside it'] },
    pitch: { aliases: ['place a tent', 'put a tent', 'camp'] },
    crossed: { label: 'crossed out' },
    cross: { aliases: ['mark', 'rule out'] },
  },
  view(s, { result }) {
    const { size, trees, cells } = s;
    const g = shapeOf(size);
    const isTree = new Set(trees);
    const tents = tentsOf(cells);
    const { bad, why } = faults(s, cells);
    const wrong = new Set(s.wrong);
    const clash = new Set(bad);
    const have = counts(s, cells);
    const beside = (i: number) => g.side[i].some((j) => isTree.has(j));
    const need = (kind: string, got: number, want: number) =>
      `${kind} has ${got} of ${want} ${want === 1 ? 'tent' : 'tents'}`;

    const sheet = miniSheet(s, {
      most: TENT,
      unit: { one: 'mark', many: 'marks' },
      cols: size,
      open: (i) => !isTree.has(i),
      tools: [
        { value: TENT, label: 'Tent', does: 'Pitch a tent in' },
        { value: CROSS, label: 'Cross out', mark: 'cross', does: 'Cross out' },
      ],
    });
    const tools = sheet.parts.map((p) =>
      'choices' in p
        ? {
            ...p,
            choices: {
              ...p.choices,
              items: p.choices.items?.map((c, k) => (k ? c : { ...c, art: 'tent' })),
            },
          }
        : p,
    );
    const moves = (sheet.moves as MiniTap[]).map((m) => {
      const i = m.to as number;
      const v = (m.move![1] as number[][])[0][1];
      const a = m.a11y as MiniA11y;
      const [r, c] = [g.row(i), g.col(i)];
      const a11y: MiniA11y =
        v === TENT
          ? {
              ...a,
              thing: 'pitch',
              about: [
                beside(i) ? 'beside a tree' : 'no tree beside it',
                g.around[i].some((j) => cells[j] === TENT) && 'touches another tent',
                need('row', have.rows[r], s.rows[r]),
                need('column', have.cols[c], s.cols[c]),
              ],
            }
          : v === CROSS
            ? { ...a, thing: 'cross', about: [cells[i] === TENT && 'removes a tent'] }
            : { ...a, about: [cells[i] === TENT ? 'removes a tent' : 'removes a cross'] };
      return { ...m, a11y };
    });

    const board = miniGrid(
      size,
      size,
      (i, r, c) => {
        if (isTree.has(i))
          return { piece: { art: 'tree', tone: 'dark', a11y: { label: 'tree', thing: 'tree' } } };
        const v = cells[i];
        const off = !result && (wrong.has(i) || clash.has(i));
        return {
          piece:
            v === TENT
              ? { art: 'tent', tone: 'hold' }
              : v === CROSS && !result
                ? { mark: 'cross', a11y: { thing: 'crossed' } }
                : undefined,
          faint: v === CROSS && !result,
          alert: off,
          a11y: result
            ? undefined
            : {
                about: [
                  off && (wrong.has(i) ? 'wrong' : 'breaks a rule'),
                  beside(i) && 'beside a tree',
                  need('row', have.rows[r], s.rows[r]),
                  need('column', have.cols[c], s.cols[c]),
                ],
              },
        };
      },
      { clues: { top: s.cols.map(String), left: s.rows.map(String) } },
    );
    return {
      score: `${tents.length}/${trees.length}`,
      prompt: result
        ? ''
        : why.replace(/\.$/, '') ||
          (tents.length >= trees.length ? 'Something is off' : 'One tent beside each tree'),
      a11y: {
        label: result
          ? 'Every tree has its tent'
          : `${tents.length} of ${trees.length} tents pitched`,
        about: result
          ? []
          : [
              'each tent shares a side with its own tree',
              'tents never touch, even at a corner',
              `tents per row: ${s.rows.join(', ')}`,
              `tents per column: ${s.cols.join(', ')}`,
            ],
      },
      parts: [{ ...board, a11y: `${size} by ${size} campsite` }, ...(result ? [] : tools)],
      moves,
      puzzle: sheet.puzzle,
    };
  },
});
