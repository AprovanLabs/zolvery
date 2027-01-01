import { defineSummary } from 'zolvery';
import { choosing, LANES, ROUNDS, roundOf, type View } from './rules';

export default defineSummary<View>((v, { result }) => {
  if (choosing(v)) return { note: 'Choosing decks' };
  return {
    scores: v.sides.map((s) => s.gate),
    unit: 'gate left',
    note: result ? undefined : `Round ${roundOf(v)} of ${ROUNDS}`,
    board: {
      rows: 2,
      cols: LANES,
      look: 'tiles',
      cells: [1, 0].flatMap((seat) =>
        v.sides[seat].lanes.map((a) => (a ? { piece: { seat, label: String(a.grit) } } : null)),
      ),
    },
  };
});
