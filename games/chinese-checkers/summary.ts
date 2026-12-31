import { defineSummary } from 'zolvery';
import { home, type State } from './board';

export default defineSummary<State>((s, { result }) => ({
  scores: s.corners.map((_, seat) => home(s, seat)),
  unit: 'marbles home',
  note: result ? undefined : `First to ${s.each} home wins`,
}));
