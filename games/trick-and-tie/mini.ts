import { defineMini, type MiniPart, miniButton, miniTrick, rankLabel } from 'zolvery';
import { GOAL, HAND, pending, power, RULES, tricksOf, type View } from './rules';

const ORDER = 'ranks run 3, 2, A, K, Q, J, 10 down to 4';

export default defineMini<View>({
  watch: false,
  scored: true,
  accent: 'clay',
  things: {
    dare: {
      icon: 'challenge',
      aliases: ['put', 'i put', 'challenge', 'raise'],
      about: ['if they fold you score 1 point', 'if they accept, this hand decides the game'],
    },
    accept: {
      icon: 'yes',
      aliases: ['see', 'call', 'play on'],
      about: ['this hand decides the game'],
    },
    fold: { icon: 'pass', aliases: ['give up', 'throw in'] },
  },
  view(v, ctx) {
    const last = v.done[v.done.length - 1];
    const staked = v.dare !== null;
    const tally = `Tricks: {0} ${tricksOf(v.done, 0)}, {1} ${tricksOf(v.done, 1)}`;
    const progress: MiniPart = {
      optional: true,
      a11y: 'This hand',
      stats: [
        {
          label: `Hand ${v.hand + 1}`,
          pips: Array.from({ length: HAND }, (_, i) =>
            v.done[i] ? (v.done[i].winner ?? 'quiet') : null,
          ),
          a11y: tally,
        },
        {
          label: 'Stake',
          value: staked ? 'Game' : 1,
          tone: staked ? 'hold' : undefined,
          a11y: staked ? 'This hand is for the whole game' : 'This hand is worth 1 point',
        },
      ],
    };

    if (v.over) {
      const h = v.history[v.history.length - 1];
      const next = miniButton('Next hand', ['next'], 'next', {
        label: 'Start the next hand',
        icon: 'yes',
      });
      const said =
        h.winner === null
          ? 'Trick and tie. Nobody scores'
          : h.how === 'folded'
            ? `{${1 - h.winner}} folded. {${h.winner}} won 1 point`
            : `{${h.winner}} won ${h.how === 'dared' ? 'the game' : '1 point'}`;
      const plays = v.trick.length ? v.trick : last?.plays;
      return {
        prompt: said,
        a11y: { label: said, about: [tally, `first to ${GOAL} wins`] },
        parts: [
          ...(plays
            ? [
                {
                  a11y: 'Last trick',
                  table: {
                    trick: plays,
                    winner: v.trick.length ? undefined : (last?.winner ?? undefined),
                  },
                },
              ]
            : []),
          progress,
          ...(ctx.result ? [] : [next.part]),
        ],
        moves: next.moves,
      };
    }

    const dared = pending(v);
    const t = miniTrick(ctx, {
      hand: v.cards,
      trick: v.trick,
      play: (card) => ['play', card],
      rules: { ...RULES, power },
      legal: dared ? [] : v.cards,
      most: HAND,
      last,
      about: (card) => [
        power(card) > 14 && (card[0] === '3' ? 'the highest rank' : 'second highest rank'),
      ],
    });
    const parts = [progress, ...t.parts];
    const a11y = {
      label: `Hand ${v.hand + 1}. ${tally}`,
      about: [
        t.a11y as string | undefined,
        staked && `{${v.dare}} dared for the whole game`,
        ORDER,
        `first to ${GOAL} wins`,
      ],
    };
    const mine = ctx.myTurn && !ctx.result;
    if (dared) {
      if (!mine) return { ...t, prompt: `{${v.dare}} dared for the whole game`, parts, a11y };
      const fatal = v.scores[1 - ctx.me] === GOAL - 1;
      return {
        prompt: `{${v.dare}} dares you to play for the whole game`,
        brief: 'Play for the whole game?',
        a11y,
        parts: [
          ...parts,
          {
            id: 'answer',
            a11y: 'Answer the dare',
            choices: {
              look: 'buttons',
              cols: 2,
              items: [
                { id: 'accept', label: 'Accept', main: true },
                { id: 'fold', label: 'Fold' },
              ],
            },
          },
        ],
        moves: [
          {
            to: 'answer:accept',
            move: ['accept'],
            a11y: { label: 'Accept the dare', thing: 'accept' },
          },
          {
            to: 'answer:fold',
            move: ['fold'],
            a11y: {
              label: 'Fold',
              thing: 'fold',
              about: [fatal ? 'loses the game' : 'gives them 1 point'],
            },
          },
        ],
      };
    }
    if (!mine) return { ...t, parts, a11y };
    const led = v.trick[0]?.card;
    return {
      ...t,
      prompt: led ? `Beat the ${rankLabel(led)} or give it up` : t.prompt,
      a11y,
      parts: staked
        ? parts
        : [...parts, { id: 'call', choices: { items: [{ id: 'dare', label: 'Dare' }] } }],
      moves: staked
        ? t.moves
        : [
            ...t.moves,
            {
              to: 'call:dare',
              move: ['dare'],
              confirm: true,
              ask: 'Dare them to play for the whole game?',
              label: 'Dare',
              a11y: {
                label: 'Dare them to play for the whole game',
                thing: 'dare',
                caution: 'If they accept, this hand decides the game',
              },
            },
          ],
    };
  },
});
