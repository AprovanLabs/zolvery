import {
  aceLow,
  cardName,
  defineMini,
  MINI_INPUT,
  type MiniChoice,
  type MiniMove,
  type MiniPart,
  type MiniPile,
  type MiniSet,
  type PlayingCard,
} from 'zolvery';
import { closing, isFinal, limit, MOST, type View } from './rules';

const NAMES: Record<string, [string, string]> = {
  A: ['ace', 'aces'],
  '2': ['two', 'twos'],
  '3': ['three', 'threes'],
  '4': ['four', 'fours'],
  '5': ['five', 'fives'],
  '6': ['six', 'sixes'],
  '7': ['seven', 'sevens'],
};
const NUM = ['', 'one', 'two', 'three', 'four'];
const many = (r: string) => NAMES[r][1];
const claimText = (n: number, r: string) => `${NUM[n]} ${NAMES[r][n === 1 ? 0 : 1]}`;
const cardsText = (n: number) => `${n} card${n === 1 ? '' : 's'}`;
const held = (cards: readonly PlayingCard[], r: string) => cards.filter((c) => c[0] === r).length;

export default defineMini<View>({
  scored: true,
  accent: 'clay',
  things: {
    doubt: { icon: 'challenge', aliases: ['i doubt it', 'call the bluff', 'liar', 'challenge'] },
    trust: { icon: 'yes', aliases: ['believe it', 'trust', 'let it go', 'accept'] },
    claim: { icon: 'card', aliases: ['play', 'lay down', 'bluff'] },
    truth: { about: ['the rank to claim, an honest play'] },
  },
  view(v, { me, myTurn, result, watching, room }) {
    const small = room === 'watch';
    const seats = v.left.length;
    const rank = v.ranks[v.at];
    const c = v.claim;
    const end = closing(v, v.left);
    const final = isFinal(c, v.left);
    const fresh = v.doubt && !c && v.doubted === v.turns ? v.doubt : null;
    const left = limit(seats) - v.turns;
    const said = c ? `{${c.seat}} claimed ${claimText(c.count, c.rank)}` : '';
    const verdict = fresh
      ? `${fresh.lied ? 'Bluff!' : 'True!'} {${fresh.taker}} took ${cardsText(fresh.took)}`
      : '';

    const piles: MiniPile[] = [];
    if (fresh)
      piles.push({
        seat: fresh.claim.seat,
        label: fresh.lied ? 'Bluff' : 'Truth',
        cards: fresh.cards.map((card) => {
          const ok = card[0] === fresh.claim.rank;
          return {
            card,
            tone: ok ? 'good' : 'bad',
            a11y: { value: aceLow(card), about: [ok ? 'as claimed' : 'not as claimed'] },
          };
        }),
        a11y: `{${fresh.claim.seat}'s} cards, claimed as ${claimText(fresh.claim.count, fresh.claim.rank)}`,
      });
    else
      piles.push({
        id: 'pile',
        card: v.pile ? { back: true } : null,
        count: v.pile || undefined,
        seat: c?.seat,
        label: c ? claimText(c.count, c.rank) : v.pile ? 'Pile' : 'Empty pile',
        a11y: v.pile ? `Pile, ${cardsText(v.pile)}` : 'Empty pile',
      });
    if (!result && !end)
      piles.push({
        id: 'rank',
        card: { label: rank, tone: 'accent' },
        label: myTurn ? 'You claim' : 'Next claim',
        a11y: {
          label: `Next claim: ${many(rank)}`,
          about: [
            `then ${[1, 2, 3].map((k) => many(v.ranks[(v.at + k) % v.ranks.length])).join(', ')}`,
          ],
        },
      });

    const playing = myTurn && !end && !result;
    // A long hand takes two rows and leaves no room for the table.
    const long = !watching && v.cards.length > 10;
    const parts: MiniPart[] = [];
    if (long && !(small && playing))
      parts.push({
        a11y: 'Table',
        stats: [
          fresh
            ? {
                label: fresh.lied ? 'Bluff' : 'Truth',
                value: fresh.cards.map((x) => x[0]).join(' '),
                tone: fresh.lied ? 'bad' : 'good',
                a11y: `{${fresh.claim.seat}'s} cards were ${fresh.lied ? 'a bluff' : 'true'}`,
              }
            : {
                label: 'Pile',
                value: v.pile,
                tone: c?.seat,
                a11y: `Pile, ${cardsText(v.pile)}`,
              },
          ...(!result && !end
            ? [
                {
                  label: myTurn ? 'You claim' : 'Next claim',
                  value: rank,
                  a11y: `Next claim: ${many(rank)}`,
                },
              ]
            : []),
          ...(!result && left <= seats * 3 && left > 0
            ? [{ label: 'Turns left', value: left }]
            : []),
        ],
      });
    if (!long && !result && left <= seats * 3 && left > 0)
      parts.push({
        optional: true,
        a11y: 'Time',
        stats: [
          { label: 'Turns left', value: left, a11y: `${left} turns left, then fewest cards wins` },
        ],
      });
    if (!(small && playing) && !long)
      parts.push({
        a11y: fresh ? 'Revealed cards' : 'Table',
        table: { look: 'row', piles, most: 2 },
      });

    if (!watching && v.cards.length && !(small && (end || result)))
      parts.push({
        a11y: 'Your hand',
        hand: {
          most: Math.ceil(28 / seats),
          cards: v.cards.map((card) => {
            const ok = playing && card[0] === rank;
            return {
              card,
              tone: ok ? 'good' : undefined,
              a11y: { value: aceLow(card), thing: ok ? 'truth' : undefined },
            };
          }),
        },
      });

    const moves: MiniMove[] = [];
    if (!watching && !result) {
      const items: MiniChoice[] = [
        { id: 'doubt', label: small ? 'Doubt' : 'I doubt it!', main: end },
      ];
      items.push(
        end
          ? { id: 'trust', label: small ? 'Trust' : 'Let it stand' }
          : { id: 'claim', label: `Claim ${many(rank)}`, main: true },
      );
      if (!small || myTurn) parts.push({ a11y: 'Actions', choices: { cols: 2, items } });
    }
    if (myTurn && c) {
      const have = held(v.cards, c.rank);
      const buried = held(v.mine, c.rank);
      moves.push({
        to: 'choices:doubt',
        move: ['doubt', v.turns],
        a11y: {
          label: `Doubt {${c.seat}'s} ${claimText(c.count, c.rank)}`,
          thing: 'doubt',
          about: [
            `whoever is wrong takes ${cardsText(v.pile)}`,
            `you hold ${have ? claimText(have, c.rank) : `no ${many(c.rank)}`}`,
            buried > 0 && `you put ${claimText(buried, c.rank)} in the pile`,
            !final && `{${c.seat}} {${c.seat}:have|has} ${cardsText(v.left[c.seat])} left`,
            final && 'their last cards',
          ],
        },
      });
      if (end)
        moves.push({
          to: 'choices:trust',
          move: ['trust'],
          a11y: {
            label: 'Let it stand',
            thing: 'trust',
            about: [
              final
                ? `{${c.seat}} {${c.seat}:win|wins} unless someone doubts`
                : 'ends the game, fewest cards wins',
            ],
          },
        });
    }
    if (playing) {
      const have = held(v.cards, rank);
      const at = (i: number) => `hand:${i}`;
      const honest = v.cards.flatMap((x, i) => (x[0] === rank ? [at(i)] : [])).slice(0, MOST);
      const suggest: MiniSet[] = v.cards.map((x, i) => ({
        set: [at(i)],
        a11y: {
          label: `Play the ${cardName(x).toLowerCase()} as ${claimText(1, rank)}`,
          about: [x[0] === rank ? 'an honest play' : 'a bluff'],
          value: 1,
        },
      }));
      if (honest.length > 1)
        suggest.unshift({
          set: honest,
          a11y: {
            label: `Play all your ${many(rank)} as ${claimText(honest.length, rank)}`,
            about: ['an honest play'],
            value: honest.length,
          },
        });
      moves.push({
        pick: {
          from: v.cards.map((_, i) => `hand:${i}`),
          values: v.cards,
          min: 1,
          max: Math.min(MOST, v.cards.length),
          suggest,
          submit: 'choices:claim',
          label: small ? 'Claim {n}' : `Claim {n} as ${many(rank)}`,
          move: ['play', MINI_INPUT],
          a11y: {
            label: `Play cards as ${many(rank)}`,
            thing: 'claim',
            about: [
              `you hold ${have ? claimText(have, rank) : `no ${many(rank)}`}`,
              'any other rank is a bluff',
              !!c && `lets {${c.seat}'s} claim stand`,
              v.cards.length <= MOST && 'playing them all can win',
            ],
          },
        },
      });
    }

    let prompt: string;
    if (result)
      prompt = fresh
        ? verdict
        : v.left.includes(0)
          ? 'Nobody doubted'
          : 'Out of turns. Fewest cards wins';
    else if (end && c)
      prompt = myTurn ? (final ? `{${c.seat}} went out. Doubt it?` : 'Last play. Doubt it?') : said;
    else if (fresh) prompt = verdict;
    else if (c) prompt = said;
    else prompt = myTurn ? `Pick cards to claim as ${many(rank)}` : '';

    return {
      prompt,
      a11y: {
        label: result
          ? `{${me}} finished with ${cardsText(v.left[me])}`
          : end
            ? 'The last play of the game'
            : `Next claim is ${many(rank)}. ${cardsText(v.pile)} in the pile`,
        about: [
          fresh &&
            `{${fresh.by}} doubted {${fresh.claim.seat}'s} ${claimText(fresh.claim.count, fresh.claim.rank)}`,
          fresh && `revealed: ${fresh.cards.map((x) => cardName(x).toLowerCase()).join(', ')}`,
          end && said,
          !result && left <= seats * 3 && left > 0 && `${left} turns left`,
        ],
      },
      parts,
      moves,
    };
  },
});
