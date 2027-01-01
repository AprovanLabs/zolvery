// Generates valleys for Before the Orchard whose history has one order.
import { turnBoard } from 'zolvery';
import { g, parse, SIZE, write } from '../../games/before-the-orchard/valley';
import { fill } from './bank';
import { makeValley } from './before-the-orchard/maker';

function same(text: string): string {
  const { events, today } = parse(text).valley;
  const cells = g.fill(
    (i) =>
      `${today[i]}${events
        .filter((e) => e.cells.includes(i))
        .map((e) => e.kind.slice(0, 2))
        .sort()
        .join('')}`,
  );
  return [0, 1, 2, 3, 4, 5, 6, 7].map((w) => turnBoard(cells, SIZE, SIZE, w).join()).sort()[0];
}

await fill('before-the-orchard', {
  make(level, random) {
    const m = makeValley(level, random);
    return m && write(m.events, m.answer);
  },
  same,
});
