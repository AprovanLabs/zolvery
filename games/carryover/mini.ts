import { defineMini, type MiniPart, miniButton, miniTrick, rankValue } from 'zolvery';
import { HAND, type View } from './rules';

export default defineMini<View>({
  watch: false,
  scored: true,
  order: 2,
  accent: 'leaf',
  view(v, ctx) {
    const last = v.done[v.done.length - 1];
    const them = 1 - ctx.me;
    const tally = `This hand: you ${v.taken[ctx.me]}, {${them}} ${v.taken[them]}`;
    const progress: MiniPart = {
      optional: true,
      a11y: 'Progress',
      stats: [
        {
          label: `Hand ${v.hand + 1}/${v.length}`,
          pips: Array.from({ length: HAND }, (_, i) => v.done[i]?.winner ?? null),
          a11y: {
            label: `Hand ${v.hand + 1} of ${v.length}, trick ${Math.min(HAND, v.done.length + 1)} of ${HAND}`,
            about: [tally],
          },
        },
      ],
    };
    if (v.over) {
      const next = miniButton('Next hand', ['next'], 'next', {
        label: 'Start the next hand',
        icon: 'yes',
      });
      return {
        prompt: `Hand ${v.hand + 1}: ${v.taken[ctx.me]} to ${v.taken[them]}`,
        a11y: tally,
        parts: [
          {
            table: {
              trick: last.plays,
              winner: last.winner,
              center: { value: last.points, a11y: `Worth ${last.points} points` },
            },
          },
          progress,
          ...(ctx.result ? [] : [next.part]),
        ],
        moves: next.moves,
      };
    }
    const t = miniTrick(ctx, {
      hand: v.cards,
      trick: v.trick,
      play: (card) => ['play', card],
      most: HAND,
      last,
      about: (card, wins) => [
        wins && `wins ${v.prize} points`,
        (wins || !v.trick.length) &&
          v.done.length < HAND - 1 &&
          `if it wins, the next trick is worth ${rankValue(card)}`,
      ],
      center: {
        label: 'Prize',
        value: v.prize,
        look: 'prize',
        a11y: {
          label: `This trick is worth ${v.prize} points`,
          about: ['the winning card sets the worth of the next trick'],
        },
      },
    });
    return {
      ...t,
      parts: [progress, ...t.parts],
      a11y: { label: tally, about: [t.a11y as string | undefined] },
    };
  },
});
