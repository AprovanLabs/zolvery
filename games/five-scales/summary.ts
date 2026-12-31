import { defineSummary, type SketchCell } from 'zolvery';
import { leader, PRIZES, SCALES, type State, scores, settled } from './rules';

export default defineSummary<State>((s) => ({
  scores: scores(s),
  unit: 'points',
  board: {
    rows: SCALES,
    cols: 3,
    accent: 'lilac',
    cells: s.scales.flatMap(({ pans, queue }, at): SketchCell[] => {
      const pan = (seat: number): SketchCell => ({
        piece: pans[seat] ? { seat, label: String(pans[seat]) } : undefined,
        last: s.last?.at === at && s.last.seat === seat,
      });
      const won = settled(s.scales[at]) ? leader(pans) : null;
      return [
        pan(0),
        {
          tint: won ?? undefined,
          piece: {
            shape: 'square',
            tone: queue.length ? 'hold' : 'light',
            label: String(PRIZES[at]),
          },
        },
        pan(1),
      ];
    }),
  },
}));
