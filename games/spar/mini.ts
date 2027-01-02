import { cardName, defineMini, type MiniPart, miniButton, miniTrick } from 'zolvery';
import { HAND, prize, type View } from './rules';

const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

export default defineMini<View>({
  watch: false,
  scored: true,
  players: 4,
  settings: { goal: 'three' },
  accent: 'sand',
  view(v, ctx) {
    const last = v.done[v.done.length - 1];
    const at = Math.min(HAND, v.done.length + 1);
    const where = `Hand ${v.hand + 1}, trick ${at} of ${HAND}`;
    const progress: MiniPart = {
      optional: true,
      a11y: 'Progress',
      stats: [
        {
          label: `Hand ${v.hand + 1}`,
          pips: Array.from({ length: HAND }, (_, i) =>
            i < v.done.length ? 'accent' : i === HAND - 1 ? 'hold' : null,
          ),
          a11y: { label: where, about: ['only the fifth trick scores'] },
        },
      ],
    };
    if (v.over) {
      const h = v.history[v.history.length - 1];
      const next = miniButton('Next hand', ['next'], 'next', {
        label: 'Start the next hand',
        icon: 'yes',
      });
      const said = `{${h.seat}} won ${pts(h.points)}`;
      return {
        prompt: said,
        a11y: {
          label: said,
          about: [`with the ${cardName(h.card).toLowerCase()}`, `first to ${v.goal} wins`],
        },
        parts: [
          { a11y: 'Last trick', table: { trick: last.plays, winner: last.winner } },
          progress,
          ...(ctx.result ? [] : [next.part]),
        ],
        moves: next.moves,
      };
    }
    const final = v.done.length === HAND - 1;
    const t = miniTrick(ctx, {
      hand: v.cards,
      trick: v.trick,
      play: (card) => ['play', card],
      most: HAND,
      last,
      about: (card) => {
        if (final) return [`wins ${pts(prize(card))} if it takes the trick`];
        if (v.done.length !== HAND - 2) return [];
        const kept = v.cards.find((c) => c !== card)!;
        return [
          `keeps the ${cardName(kept).toLowerCase()} for the last trick`,
          `worth ${pts(prize(kept))} if it wins`,
        ];
      },
    });
    return {
      ...t,
      prompt: final && ctx.myTurn && !ctx.result ? 'Last trick. Turn your card over' : t.prompt,
      parts: [progress, ...t.parts],
      a11y: {
        label: where,
        about: [
          t.a11y as string | undefined,
          'winning the fifth trick pays 3 with a six, 2 with a seven, otherwise 1',
          `first to ${v.goal} wins`,
        ],
      },
    };
  },
});
