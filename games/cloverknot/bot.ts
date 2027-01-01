import {
  type CrossPlay,
  countLetters,
  type FoundPlay,
  findPlays,
  type Random,
  routes,
  type Strength,
  withoutLetters,
} from 'zolvery';
import { patch, pointsFor, type View } from './patch';
import { words } from './rules';

interface Level {
  longest: number;
  nodes: number;
  most: number;
  /** Share of the best score the bot aims for. */
  aim: number;
}

const LEVELS: Record<Strength, Level> = {
  easy: { longest: 5, nodes: 4000, most: 40, aim: 0.5 },
  medium: { longest: 6, nodes: 8000, most: 30, aim: 0.7 },
  hard: { longest: 7, nodes: 12000, most: 20, aim: 1 },
};

const AWKWARD = 'kvwy';

/** What the letters kept for next turn are worth. */
function keep(rack: string): number {
  if (!rack) return 0;
  let v = 0;
  const vowels = countLetters(rack) / rack.length;
  v -= Math.abs(vowels - 0.42) * 4;
  v -= countLetters(rack, AWKWARD) * 0.8;
  v += Math.min(1, countLetters(rack, 's'));
  for (let i = 0; i < rack.length; i++) if (rack.indexOf(rack[i]) < i) v -= 1;
  return v;
}

export function plays(s: View, strength: Strength, random: Random): FoundPlay[] {
  const level = LEVELS[strength] ?? LEVELS.medium;
  const left = s.clovers.filter((i) => !patch.letter(s.board, i));
  const lastRound = s.turns >= (s.each - 1) * s.scores.length;
  const far =
    strength === 'hard' && left.length ? routes(patch.grid, left, { open: patch.open }) : null;
  const score = (p: CrossPlay) => {
    let v = pointsFor(p, s.clovers);
    if (strength !== 'hard') return v;
    if (!lastRound) v += keep(withoutLetters(s.rack, p.tiles.map(([, l]) => l).join(''))!);
    // Ending beside a clover hands it to the next player.
    if (far)
      for (const [i] of p.tiles) {
        const d = far.steps[i];
        if (d === 1) v -= 1.5;
        else if (d === 2) v -= 0.3;
      }
    return v;
  };
  const find = (common: boolean) =>
    findPlays(patch, s.board, s.rack, common ? words.common : words, {
      accept: words,
      score,
      most: level.most,
      nodes: common ? level.nodes : 20000,
      longest: common ? level.longest : undefined,
      random,
    });
  const found = find(true);
  return found.length ? found : find(false);
}

/** The tiles to lay, or the letters to swap. */
export function choose(
  s: View,
  strength: Strength,
  random: Random,
): ['play', FoundPlay['tiles']] | ['swap', string] {
  const level = LEVELS[strength] ?? LEVELS.medium;
  const found = plays(s, strength, random);
  if (!found.length) return ['swap', s.rack];
  const best = found[0];
  if (level.aim >= 1) return ['play', best.tiles];
  const goal = best.score * level.aim;
  const near = found
    .slice()
    .sort((a, b) => Math.abs(a.score - goal) - Math.abs(b.score - goal))
    .slice(0, 5);
  return ['play', random.pick(near).tiles];
}
