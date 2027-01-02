import {
  cardName,
  defineMini,
  judgeTrick,
  type MiniPart,
  miniButton,
  miniTrick,
  rankLabel,
  rankValue,
} from 'zolvery';
import { HAND, legal, RULES, type View } from './rules';

export default defineMini<View>({
  watch: false,
  scored: true,
  players: 4,
  settings: { length: 'three' },
  accent: 'leaf',
  view(v, ctx) {
    const last = v.done[v.done.length - 1];
    const at = Math.min(HAND, v.done.length + 1);
    const where = `Round ${v.round + 1} of ${v.length}, trick ${at} of ${HAND}`;
    const progress: MiniPart = {
      optional: true,
      a11y: 'Progress',
      stats: [
        {
          label: `Round ${v.round + 1}/${v.length}`,
          pips: Array.from({ length: HAND }, (_, i) =>
            i < v.done.length ? 'accent' : i === HAND - 1 ? 'bad' : null,
          ),
          a11y: { label: where, about: ['only the last trick costs points'] },
        },
      ],
    };
    if (v.over) {
      const h = v.history[v.history.length - 1];
      const next = miniButton('Next round', ['next'], 'next', {
        label: 'Start the next round',
        icon: 'yes',
      });
      const said = `{${h.seat}} {${h.seat}:take|takes} ${h.change[h.seat]} points`;
      return {
        prompt: said,
        a11y: {
          label: said,
          about: [
            `with the ${cardName(h.card).toLowerCase()}`,
            'fewest points wins',
            ...h.change.flatMap((c, i) => (c < 0 ? [`{${i}} dropped ${-c} points`] : [])),
          ].slice(0, 5),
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
    const best = judgeTrick(v.trick, RULES);
    const options = legal(v.cards, v.trick);
    const high = best ? rankValue(best.card) : 0;
    const t = miniTrick(ctx, {
      hand: v.cards,
      trick: v.trick,
      play: (card) => ['play', card],
      rules: RULES,
      legal: options,
      most: HAND,
      last,
      about: (card) => [
        final && `costs ${rankValue(card)} points if it wins`,
        final && 'turns over every last card',
        !!best && rankValue(card) < high && 'your lowest card',
        v.done.length === HAND - 2 &&
          `leaves you the ${cardName(v.cards.find((c) => c !== card)!).toLowerCase()} for the last trick`,
      ],
    });
    let prompt = t.prompt;
    if (ctx.myTurn && !ctx.result) {
      if (final) prompt = 'Last trick. Turn your card over';
      else if (best) {
        const r = rankLabel(best.card);
        if (options.every((c) => rankValue(c) < high))
          prompt = `Can't beat the ${r}. Play your lowest`;
        else if (rankValue(v.cards[0]) >= high) prompt = 'Play any card';
        else prompt = `Play ${r} or higher, or your lowest`;
      }
    }
    return {
      ...t,
      prompt,
      parts: [progress, ...t.parts],
      a11y: {
        label: where,
        about: [t.a11y as string | undefined, 'the winner of the last trick takes penalty points'],
      },
    };
  },
});
