import { defineSummary } from 'zolvery';
import { mapOf, type State, scores, townAt, unitAt } from './rules';

export default defineSummary<State>((s, { result }) => ({
  scores: scores(s),
  unit: 'points',
  note: result ? undefined : `Round ${s.round} of ${s.rounds}`,
  // The map stays hidden while the match is played.
  board: !s.over
    ? undefined
    : {
        rows: s.size,
        cols: s.size,
        look: 'framed',
        accent: 'sky',
        cells: mapOf(s.size).g.cells.map((i) => {
          const t = townAt(s, i);
          const u = unitAt(s, i);
          if (t && t.owner < 0) return { piece: { shape: 'square', tone: 'light' } };
          if (t)
            return {
              tint: t.owner,
              piece: u
                ? { seat: u.seat }
                : { seat: t.owner, shape: 'square', label: String(t.level) },
            };
          if (u) return { piece: { seat: u.seat } };
          return s.land[i] === 'w' ? { tint: 'accent' } : null;
        }),
      },
}));
