import {
  defineMini,
  type MahjongTile,
  type MiniMove,
  mahjongName,
  mahjongRank,
  miniTable,
  miniTableTool,
  miniTableWords,
} from 'zolvery';
import { free, groups, KINDS, layoutOf, type Pair, remaining, type View } from './rules';

const SUITS: Record<string, string[]> = {
  d: ['circles', 'coins', 'balls'],
  b: ['sticks', 'bams', 'bamboos'],
  c: ['cracks', 'craks', 'symbols'],
};
const nameOf = (k: number) => mahjongName(KINDS[k]).toLowerCase();
const alsoOf = (t: MahjongTile): string[] => {
  const r = mahjongRank(t);
  if (t[1] === 'w') return [mahjongName(t).split(' ')[0].toLowerCase()];
  if (t[1] === 'r') return r === 2 ? ['leaf'] : r === 3 ? ['frame', 'soap'] : [];
  return SUITS[t[1]].map((s) => `${r} ${s}`);
};
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export default defineMini<View>({
  voiceOnly: true,
  view(v, { myTurn, result, watching, daily }) {
    const l = layoutOf(v);
    const t = v.tiles;
    const left = remaining(t);
    const live = myTurn && !result && !watching && left > 0;
    if (!live)
      return {
        a11y: left
          ? `${count(left, 'tile')} left on the ${l.name} board.`
          : 'Every tile is cleared.',
      };

    const table = miniTable(`${l.name} layout`, {
      noun: 'tile',
      pairs: true,
      ask: 'Which one matches it?',
    });
    // Every free tile gets a number, in reading order, so numbers give no pairs away.
    const open = t
      .flatMap((_, i) => (free(l, t, i) ? [i] : []))
      .sort((a, b) => l.spots[a].y - l.spots[b].y || l.spots[a].x - l.spots[b].x);
    const at = new Map<number, number>();
    // Alike tiles pair up in the order the board draws them.
    const drawn = (i: number) => `${nameOf(t[i])}${v.hint?.includes(i) ? ', hint' : ''}`;
    const seen = new Map<string, number>();
    const skip = new Map<number, number>();
    for (let i = 0; i < t.length; i++) {
      if (!free(l, t, i)) continue;
      const k = drawn(i);
      skip.set(i, seen.get(k) ?? 0);
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    open.forEach((i, k) => {
      const s = l.spots[i];
      const name = nameOf(t[i]);
      at.set(
        i,
        table.add({
          name,
          also: alsoOf(KINDS[t[i]]),
          n: k + 1,
          x: s.x,
          y: s.y,
          find: drawn(i),
          skip: skip.get(i),
          label: `${name}, tile ${k + 1}`,
        }),
      );
    });
    const num = (i: number) => at.get(i)! + 1;
    const words = ([a, b]: Pair) => `${nameOf(t[a])} tiles ${num(a)} and ${num(b)}`;
    const hinted = ([a, b]: Pair) => !!v.hint && v.hint.includes(a) && v.hint.includes(b);

    const moves: MiniMove[] = [];
    let pairs = 0;
    for (const g of groups(l, t))
      for (let i = 0; i < g.length; i++)
        for (let j = i + 1; j < g.length; j++) {
          const p: Pair = num(g[i]) < num(g[j]) ? [g[i], g[j]] : [g[j], g[i]];
          pairs++;
          moves.push({
            from: table.at(at.get(p[0])!),
            to: table.at(at.get(p[1])!),
            move: ['match', p],
            a11y: miniTableWords(`Match the ${words(p)}`, {
              icon: 'swap',
              ...(hinted(p)
                ? {
                    aliases: [
                      'take the hinted pair',
                      'play the hint',
                      'take the hint',
                      'do the hint',
                    ],
                  }
                : {}),
              about: [hinted(p) && 'the hinted pair', g.length > 2 && `${g.length} alike are free`],
            }),
          });
        }
    if (!v.hint && pairs)
      moves.push(
        miniTableTool('Ask for a hint', ['hint'], {
          icon: 'choose',
          aliases: ['hint', 'show a hint', 'give me a hint'],
        }),
      );
    if (v.taken.length) {
      moves.push(
        miniTableTool('Undo the last pair', ['undo'], {
          icon: 'undo',
          about: [`puts back the ${nameOf(v.taken[v.taken.length - 1][2])} pair`],
        }),
        miniTableTool('Start the board over', ['restart'], {
          icon: 'swap',
          aliases: ['start over', 'reset', 'restart'],
          about: ['puts every tile back'],
        }),
      );
    }
    if (!pairs) {
      moves.push(
        miniTableTool('Shuffle the tiles left', ['shuffle'], {
          icon: 'swap',
          aliases: ['shuffle', 'shuffle tiles', 'mix them up'],
          ...(daily && !v.hints
            ? { caution: "Shuffling takes this game off today's leaderboard" }
            : {}),
        }),
        miniTableTool('End the game', ['quit'], {
          icon: 'pass',
          aliases: ['end game', 'give up'],
          caution: `Ends the game with ${count(left, 'tile')} left`,
        }),
      );
    }
    const { part, cues } = table.done();
    return {
      prompt: !pairs
        ? 'No pairs left. Undo or shuffle'
        : v.hint
          ? `Try the ${words(v.hint)}`
          : 'Match two free tiles',
      a11y: `${count(left, 'tile')} left, ${count(pairs, 'pair')} open.`,
      parts: [part],
      moves,
      cues,
      news: v.hint ? [{ move: ['hint'], says: `Try the ${words(v.hint)}` }] : [],
    };
  },
});
