import { defineMini, miniGrid, miniSheet, type Sheet } from 'zolvery';
import { CROSS, clash, type Sky, STAR } from './stars';

export default defineMini<Sky & Sheet>({
  order: 7,
  settings: { level: 'easy' },
  accent: 'sand',
  lines: 1,
  view(s, { result }) {
    const { size, regions, cells } = s;
    const stars = cells.flatMap((v, i) => (v === STAR ? [i] : []));
    const bad = new Set<number>(s.wrong);
    let why = '';
    for (const a of stars)
      for (const b of stars) {
        const c = a < b ? clash(s, a, b) : null;
        if (!c) continue;
        bad.add(a).add(b);
        why ||= c;
      }
    const sheet = miniSheet(s, {
      most: STAR,
      unit: { one: 'mark', many: 'marks' },
      cols: size,
      tools: [
        { value: STAR, label: 'Star', mark: 'star', does: 'Place a star in' },
        { value: CROSS, label: 'Cross out', mark: 'cross', does: 'Cross out' },
      ],
    });
    const board = miniGrid(
      size,
      size,
      (i) => ({
        ...(cells[i] === STAR
          ? { piece: { mark: 'star', tone: 'hold', a11y: 'star' } }
          : cells[i] === CROSS && !result
            ? { piece: { mark: 'cross', a11y: 'crossed out' }, faint: true }
            : {}),
        alert: bad.has(i) && !result,
        won: !!result && cells[i] === STAR,
      }),
      { regions },
    );
    return {
      score: `${stars.length}/${size}`,
      a11y: {
        label: `${stars.length} of ${size} stars placed`,
        about: ['one star in each row, column, and region', 'stars never touch'],
      },
      prompt: result ? '' : why || 'One star per row, column, and region',
      parts: [{ ...board, a11y: `${size} by ${size} grid` }, ...(result ? [] : sheet.parts)],
      moves: sheet.moves,
      puzzle: sheet.puzzle,
    };
  },
});
