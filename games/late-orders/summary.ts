import { defineSummary, type SketchCell } from 'zolvery';
import { FLAGS, isCommander, ROUNDS, SIZE, sideOf, tally, type View, WOODS } from './rules';

// While play goes on, spectators see only who holds each flag.
export default defineSummary<View>((v, { result }) => {
  const scores = tally(v.held);
  const cells = v.map.map((kind, i): SketchCell => {
    const p = v.at.indexOf(i);
    const flag = FLAGS.indexOf(i);
    const seat = p >= 0 ? sideOf(p) : flag >= 0 ? v.held[flag] : -1;
    return {
      piece:
        seat >= 0
          ? { seat, crowned: p >= 0 && isCommander(p) }
          : flag >= 0
            ? { tone: 'hold', shape: 'diamond' }
            : undefined,
      tint: flag >= 0 && seat >= 0 ? seat : kind === WOODS ? 'accent' : undefined,
      won: flag >= 0 && seat >= 0 && !!result?.winners.includes(seat),
    };
  });
  const round = `Round ${Math.min(v.round + 1, ROUNDS)} of ${ROUNDS}`;
  return {
    scores,
    unit: 'flags',
    note: result ? undefined : v.streak.some((n) => n > 0) ? `${round} · Hold to win` : round,
    board: { rows: SIZE, cols: SIZE, accent: 'leaf', cells },
  };
});
