import {
  cardName,
  defineMini,
  MINI_SUITS,
  type MiniPart,
  type MiniStat,
  type MiniTap,
  miniRecap,
  miniTrick,
  type PlayingCard,
  sortHand,
  suitName,
  suitOf,
  teamSeats,
  trickWinner,
} from 'zolvery';
import * as r from './rules';

const low = (c: PlayingCard) => cardName(c).toLowerCase();
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default defineMini<r.View>({
  watch: false,
  scored: true,
  accent: 'sky',
  settings: { hands: '1' },
  things: {
    pile: {
      icon: 'score',
      aliases: ['pot', 'stack'],
      about: ['the same player must win two tricks in a row to take it'],
    },
    ten: { icon: 'score', aliases: ['dehla'], about: ['only tens count toward winning the hand'] },
  },
  view(v, ctx) {
    const { me, myTurn, watching, room } = ctx;
    const us = r.teamOf(me);
    const them = 1 - us;
    const mate = r.partnerOf(me);
    const small = room === 'watch';
    const side = (t: number) =>
      watching ? `{${t}'s} team` : t === us ? 'your team' : 'the other team';
    const sideName = (t: number) => (watching ? `Team ${t + 1}` : t === us ? 'Us' : 'Them');
    const order = [1, 2, 3, 0].map((k) => (me + k) % 4);
    const handName = v.length > 1 ? `Hand ${v.hand} of ${v.length}` : 'One hand';
    const sides = r.SEATS.map((seat) => ({
      seat,
      a11y: {
        about: [
          !watching && seat === mate && 'your partner',
          !watching && r.teamOf(seat) !== us && 'opponent',
          seat === v.dealer && 'dealer',
          v.phase === 'play' && seat === v.streak && 'takes the pile with one more win',
        ],
      },
    }));
    const score = { sides, scores: r.SEATS.map((i) => v.scores[r.teamOf(i)]), unit: 'points' };

    if (v.scored) {
      const s = v.scored;
      const won = s.winner === us;
      return {
        ...score,
        ...miniRecap(ctx, {
          prompt: watching
            ? 'Hand over'
            : s.kot
              ? won
                ? 'Kot! All four tens'
                : 'They caught all four tens'
              : won
                ? 'Your team won the hand'
                : 'The other team won the hand',
          columns: ['Tens'],
          rows: [us, them].map((t) => ({
            seats: teamSeats(t, 4),
            name: sideName(t),
            values: [s.tens[t]],
            change: s.winner === t ? s.points : 0,
            total: v.length > 1 ? v.scores[t] : undefined,
            about: [r.teamOf(v.dealer) === t && 'dealt this hand'],
          })),
          next: ['next'],
          nextLabel: `Deal hand ${v.hand + 1}`,
          about: [
            s.split && "a split of the tens goes to the dealer's opponents",
            s.kot && `catching all four tens is worth ${r.KOT} points`,
          ],
        }),
      };
    }

    const cards = sortHand(v.cards);
    const done = Math.floor(v.history.length / 4);
    const rules = r.rulesFor(v.trump);
    const legal = r.legal(cards, v.trick);
    const led = v.trick.length ? suitOf(v.trick[0].card) : null;
    const setting = !v.trump && !!led && legal.length > 0 && legal[0][1] !== led;
    const best = trickWinner(v.trick, rules);
    const last = done === 12;
    const takes = v.streak === me || last;
    const tens = v.tens.map((l) => l.length);
    const inTrick = v.trick.filter((p) => r.isTen(p.card)).length;
    const t = miniTrick(ctx, {
      hand: cards,
      trick: v.trick,
      play: (card) => ['play', card],
      rules,
      legal,
      most: 13,
      last: v.lastTrick,
      about: (card, wins) =>
        [
          r.isTen(card) && 'a ten, worth catching',
          wins && takes && 'would take the pile',
          wins &&
            !takes &&
            v.streak !== null &&
            r.teamOf(v.streak) !== us &&
            v.potTens.length > 0 &&
            'breaks their streak',
          !!best && best.seat === mate && (wins ? 'beats your partner' : 'your partner is winning'),
        ]
          .filter(Boolean)
          .slice(0, 2),
    });
    const moves = setting
      ? (t.moves as MiniTap[]).map((m) => {
          const card = m.move![1] as PlayingCard;
          return {
            ...m,
            a11y: {
              label: `Play the ${low(card)}`,
              icon: 'card' as const,
              about: [
                `makes ${suitName(suitOf(card))} trump`,
                r.isTen(card) && 'a ten, worth catching',
              ],
            },
          };
        })
      : t.moves;

    const stats: MiniStat[] = [us, them].map((k) => ({
      label: sideName(k),
      value: tens[k],
      of: r.needed(k, v.dealer),
      a11y: `${side(k)} caught ${count(tens[k], 'ten')} and needs ${r.needed(k, v.dealer)}`,
    }));
    stats.push(
      v.trump
        ? { mark: MINI_SUITS[v.trump], label: 'Trump', a11y: `${suitName(v.trump)} are trump` }
        : {
            label: 'No trump',
            a11y: {
              label: 'No trump yet',
              about: ['the first player unable to follow suit sets trump'],
            },
          },
      {
        label: 'Tens in pile',
        value: v.potTens.length,
        a11y: {
          label: `Pile of ${count(v.pot, 'trick')} with ${count(v.potTens.length, 'ten')}`,
          thing: 'pile',
          about: [v.streak !== null && `{${v.streak}} takes it with one more win`],
        },
      },
    );

    const past = !v.trick.length ? v.lastTrick : null;
    const shown = past ? past.plays : v.trick;
    const row: MiniPart = {
      a11y: t.parts[0].a11y,
      table: {
        look: 'row',
        most: 4,
        piles: order.map((seat) => {
          const k = shown.findIndex((p) => p.seat === seat);
          const card = k < 0 ? null : shown[k].card;
          const won = past?.winner === seat;
          return {
            seat,
            card,
            won,
            ...(seat === v.streak
              ? { label: 'Streak' }
              : seat === mate
                ? { label: 'Partner' }
                : {}),
            a11y: {
              label: card ? `{${seat}} played the ${low(card)}` : `{${seat}} has yet to play`,
              about: [
                seat === mate && 'your partner',
                k === 0 && 'led',
                won && 'won the trick',
                seat === v.streak && 'takes the pile with one more win',
              ],
            },
          };
        }),
      },
    };
    const news = past
      ? past.took
        ? `{${past.winner}} took the pile`
        : `{${past.winner}} won`
      : '';
    let prompt = t.prompt;
    if (myTurn && setting) prompt = 'Your card sets trump';
    else if (myTurn && !led) {
      if (last) prompt = 'Last trick takes the pile';
      else if (v.streak === me) prompt = 'Win again to take the pile';
      else prompt = news ? `${news}. Lead a card` : 'Lead a card';
    } else if (!myTurn && news) prompt = news;

    return {
      ...score,
      prompt,
      a11y: {
        label: `${handName}, trick ${done + 1} of 13. Tens: ${side(us)} ${tens[us]}, ${side(them)} ${tens[them]}`,
        about: [
          t.a11y as string | undefined,
          v.trump ? `${suitName(v.trump)} are trump` : 'no trump yet',
          v.pot > 0 &&
            `${count(v.pot, 'trick')} in the pile with ${count(v.potTens.length, 'ten')}`,
          inTrick > 0 && `${count(inTrick, 'ten')} in this trick`,
          v.streak !== null && `{${v.streak}} takes the pile with one more win`,
        ],
      },
      parts: [
        { optional: true, a11y: 'Tens caught', stats },
        small || watching ? t.parts[0] : row,
        ...(watching ? [] : [{ a11y: 'Your hand', hand: { cards, most: 13 } }]),
      ],
      moves,
    };
  },
});
