import {
  defineMini,
  type MiniPart,
  type MiniPile,
  miniButton,
  type PlayingCard,
  rankValue,
} from 'zolvery';
import { COLORS, HAND, pileOf, takes, topOf, type View, worth } from './rules';

const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const color = (i: number) => COLORS[i].toLowerCase();

export default defineMini<View>({
  watch: false,
  order: 13,
  scored: true,
  accent: 'rose',
  things: {
    take: { icon: 'score', aliases: ['take', 'unseat', 'capture', 'beat'] },
    cover: { icon: 'card', aliases: ['add to the pile', 'build up'] },
  },
  view(v, { me, myTurn, result, watching, room }) {
    const them = 1 - me;
    const last = v.played[v.played.length - 1];
    const news = !last
      ? ''
      : last.took
        ? `{${last.seat}} took ${pts(last.took)}`
        : `{${last.seat}} covered ${color(pileOf(last.card))} with ${rankValue(last.card)}`;
    const tally = `this hand: {${me}} ${v.taken[me]}, {${them}} ${v.taken[them]}`;
    const small = room === 'watch';

    const piles = v.piles.map((p, i): MiniPile => {
      const top = rankValue(topOf(p));
      const hit = last && pileOf(last.card) === i ? last : undefined;
      const under = p.slice(0, -1).map(rankValue);
      return {
        id: color(i),
        ...(small
          ? { card: topOf(p), label: `${worth(p)} pts`, seat: hit?.seat }
          : { cards: p, value: worth(p), label: 'points' }),
        a11y: {
          label: `${COLORS[i]} pile, worth ${pts(worth(p))}, ${top} on top`,
          value: worth(p),
          about: [
            under.length > 0 && `on top of ${under.join(', ')}`,
            !v.over && (top === 9 ? 'nothing beats a 9' : `${top + 1} or higher takes it`),
          ],
        },
      };
    });
    const table: MiniPart = {
      a11y: 'Piles',
      table: small ? { piles, look: 'row' } : { piles, look: 'rows', deep: 6 },
    };

    if (v.over) {
      const first = (v.hand + 1) % 2;
      const next = miniButton(`Deal hand ${v.hand + 2}`, ['next'], 'next');
      return {
        prompt: `Hand ${v.hand + 1}: ${v.taken[me]} to ${v.taken[them]}`,
        a11y: { label: `Hand ${v.hand + 1} of ${v.length} is over`, about: [tally, news] },
        parts: [table, ...(result ? [] : [next.part])],
        moves: [
          {
            to: 'next:next',
            move: ['next'],
            a11y: {
              label: 'Start the next hand',
              icon: 'yes',
              about: [`{${first}} {${first}:play|plays} first`],
            },
          },
        ],
      };
    }

    const gain = (c: PlayingCard) => takes(c, v.piles[pileOf(c)]);
    const any = v.cards.some((c) => gain(c) > 0);
    const prompt = !myTurn
      ? news
      : !any
        ? news
          ? `${news}. Cover one`
          : 'Cover a pile'
        : news || 'Beat a top card to take its pile';
    return {
      prompt,
      a11y: {
        label: `Hand ${v.hand + 1} of ${v.length}. ${piles
          .map(
            (_, i) =>
              `${COLORS[i]} pile ${worth(v.piles[i])} with ${rankValue(topOf(v.piles[i]))} on top`,
          )
          .join(', ')}`,
        about: [
          v.hand > 0 && tally,
          `{${them}} {${them}:have|has} ${v.left[them]} card${v.left[them] === 1 ? '' : 's'} left`,
        ],
      },
      parts: [
        {
          optional: true,
          a11y: 'Progress',
          stats: [
            { label: 'Hand', value: v.hand + 1, of: v.length },
            { label: 'Cards left', value: Math.max(...v.left) },
          ],
        },
        table,
        ...(watching
          ? []
          : [
              {
                a11y: 'Your hand',
                hand: {
                  most: HAND,
                  cards: v.cards,
                },
              },
            ]),
      ],
      moves: v.cards.map((card, i) => {
        const p = pileOf(card);
        const n = rankValue(card);
        const took = gain(card);
        const final = v.played.length === HAND * 2 - 1;
        return {
          to: `hand:${i}`,
          move: ['play', card] as [string, string],
          a11y: {
            label: took ? `Take ${took} from ${color(p)} with ${n}` : `Cover ${color(p)} with ${n}`,
            thing: took ? 'take' : 'cover',
            value: took,
            about: [
              took ? `scores ${pts(took)}` : 'scores nothing',
              final
                ? 'ends the hand'
                : `leaves the ${color(p)} pile worth ${took ? n : worth(v.piles[p]) + n}, ${n} on top`,
              !final && n === 9 && 'nothing beats a 9',
            ],
          },
        };
      }),
    };
  },
});
