// Generates layouts for Leave a Step: a few squares that start one level up
// and two starting squares, the same for both sides after half a turn. A
// layout is kept when medium bots and hard bots each win about half the time
// from either seat.
import { type Landform, makeLandforms, type Random, symmetry } from 'zolvery';
import { game } from '../../games/leave-a-step/game';
import { g, layout, NEAR } from '../../games/leave-a-step/rules';
import { botTrial, playtest, sameBoard, vet } from './bank';

const twin = symmetry(g, 'half-turn');
const homes = twin.half.filter((i) => g.row(i) >= 3);

const step = (more: Partial<Landform<string>>): Landform<string> => ({
  kind: '^',
  passable: true,
  size: 1,
  ...more,
});

/** Ways to raise three to six squares in all. */
const SHAPES: Landform<string>[][] = [
  [step({ count: [2, 3] })],
  [step({ shape: 'ridge', size: [2, 3], wander: 0.6 })],
  [step({ size: 2 })],
  [step({ size: 3 })],
  [step({ size: 3, middle: true })],
  [step({ size: 3, middle: true }), step({ count: 1 })],
  [step({ size: 2 }), step({ count: 1 })],
  [step({ size: 1, middle: true }), step({ count: [1, 2] })],
  [step({ size: 1, middle: true }), step({ size: 2 })],
];

function make(_: string, random: Random): string | null {
  const mine = random.shuffle(homes).slice(0, 2);
  const taken = twin.both(mine);
  const made = makeLandforms(random, g, {
    ground: '.',
    symmetry: 'half-turn',
    fits: (i) => !taken.includes(i),
    forms: random.pick(SHAPES),
  });
  if (!made) return null;
  const { tiles } = made;
  const raised = g.cells.filter((i) => tiles[i] === '^');
  if (raised.length < 3 || raised.length > 6) return null;
  // Both pieces can climb soon and have room to move on the ground.
  for (const i of mine) {
    if (!raised.some((j) => g.distance(i, j) <= 2)) return null;
    if (NEAR[i].filter((j) => tiles[j] === '.' && !taken.includes(j)).length < 2) return null;
  }
  // Steps right beside the pieces hand the first player an edge.
  const beside = mine.flatMap((i) => NEAR[i].filter((j) => tiles[j] === '^'));
  if (beside.length > 1) return null;
  // At least a third of the raised squares stand off the edge, where they matter.
  const inner = raised.filter((i) => g.distance(i, 12) < 2);
  if (inner.length * 3 < raised.length) return null;
  return tiles.map((t, i) => (mine.includes(i) ? 'p' : t)).join('');
}

const trial = (strength: 'medium' | 'hard') =>
  botTrial(game, { setup: (map) => layout(map), seats: 2, strength });
const TRIALS = { medium: trial('medium'), hard: trial('hard') };

const KEEP = [0.45, 0.55] as const;

/**
 * Rounds of play: the strength, the games, and how far from even that
 * strength's mean over every round so far may be. Cheap rounds come first to
 * drop lopsided layouts early.
 */
const ROUNDS: ['medium' | 'hard', number, number][] = [
  ['medium', 80, 0.12],
  ['hard', 40, 0.13],
  ['medium', 120, 0.08],
  ['hard', 60, 0.09],
  ['medium', 200, 0.06],
  ['hard', 100, 0.07],
];

await vet('leave-a-step', {
  count: 20,
  make,
  same: sameBoard,
  // One verdict per layout, since each strength has to be even on its own.
  games: 1,
  keep: KEEP,
  trial: async (map) => {
    const won = { medium: 0, hard: 0 };
    const played = { medium: 0, hard: 0 };
    for (const [k, [strength, games, slack]] of ROUNDS.entries()) {
      const before = won[strength];
      const all = played[strength] + games;
      const need = (share: number) => (share * all - before) / games;
      const mean = await playtest(map, (m, seed) => TRIALS[strength](m, `${k}-${seed}`), {
        games,
        keep: [need(0.5 - slack), need(0.5 + slack)],
      });
      if (mean === null) return 0;
      won[strength] += mean * games;
      played[strength] = all;
    }
    return (won.medium / played.medium + won.hard / played.hard) / 2;
  },
});
