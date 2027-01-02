import {
  cardName,
  defineMini,
  isRed,
  MINI_SUITS,
  type MiniA11y,
  type MiniChoice,
  type MiniFace,
  type MiniPart,
  type MiniTap,
  miniButton,
  miniTrick,
  type PlayingCard,
  type Suit,
  sortHand,
  suitName,
  suitOf,
  trickWinner,
} from 'zolvery';
import * as r from './rules';

const ORDER: Suit[] = ['S', 'H', 'C', 'D'];
const title = (s: Suit) => suitName(s)[0].toUpperCase() + suitName(s).slice(1);
const name = (c: PlayingCard) => cardName(c).toLowerCase();
const tricks = (n: number) => `${n} trick${n === 1 ? '' : 's'}`;
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

export default defineMini<r.View>({
  watch: false,
  order: 12,
  scored: true,
  things: {
    right: { about: ['right bower, highest trump'], aliases: ['right bower', 'right', 'bower'] },
    left: { about: ['left bower, second highest trump'], aliases: ['left bower', 'left', 'bower'] },
    order: { icon: 'bid', aliases: ['order it up', 'pick it up', 'assist'] },
    call: { icon: 'bid', aliases: ['name trump', 'make trump'] },
    alone: {
      icon: 'bid',
      aliases: ['go alone', 'loner', 'lone hand'],
      about: ['your partner sits out', 'all five tricks score 4'],
    },
    pass: { icon: 'pass' },
  },
  view(v, ctx) {
    const { me, myTurn, result, watching, room } = ctx;
    const small = room === 'watch';
    const us = r.teamOf(me);
    const mate = r.partnerOf(me);
    const up = suitOf(v.up);
    const out = r.sittingOut(v);
    const side = (t: number) =>
      watching ? `{${t}'s} team` : t === us ? 'your team' : 'the other team';
    const took = (t: number) => v.tricks[t] + v.tricks[t + 2];
    const tally = `Tricks: ${side(us)} ${took(us)}, ${side(1 - us)} ${took(1 - us)}`;
    const partner = !watching && `{${mate}} is your partner`;
    const sides = r.SEATS.map((seat) => ({
      seat,
      a11y: {
        about: [
          !watching && seat === mate && 'your partner',
          !watching && r.teamOf(seat) !== us && 'opponent',
          seat === v.dealer && 'dealer',
          seat === v.maker && (v.alone ? 'called trump alone' : 'called trump'),
          seat === out && 'sits out',
        ],
      },
    }));

    const trump = v.trump;
    const called =
      trump && v.maker !== null
        ? `{${v.maker}} called ${suitName(trump)}${v.alone ? ' alone' : ''}`
        : '';
    const progress: MiniPart = {
      optional: small,
      a11y: 'This hand',
      stats: [
        {
          mark: trump ? MINI_SUITS[trump] : undefined,
          tone: trump && isRed(`9${trump}`) ? 'bad' : 'dark',
          label: trump ? `${title(trump)}${v.alone ? ', alone' : ''}` : undefined,
          a11y: called,
        },
        {
          label: watching ? 'Tricks' : 'Us',
          value: watching ? `${took(us)}–${took(1 - us)}` : took(us),
          a11y: `${side(us)}: ${tricks(took(us))}`,
        },
        ...(watching
          ? []
          : [
              {
                label: 'Them',
                value: took(1 - us),
                a11y: `The other team: ${tricks(took(1 - us))}`,
              },
            ]),
      ],
    };

    if (v.scored) {
      const s = v.scored;
      const mine = r.teamOf(s.maker) === us;
      const winner = s.change[0] ? 0 : 1;
      const gain = `+${s.change[winner]}`;
      const what =
        s.took < 3
          ? watching
            ? 'Euchred!'
            : mine
              ? 'Your team was euchred.'
              : 'You euchred them!'
          : s.took === 5
            ? s.alone
              ? 'All five, alone!'
              : 'A march!'
            : watching
              ? 'Makers made it.'
              : mine
                ? 'Your team made it.'
                : 'They made it.';
      const next = miniButton(`Deal hand ${v.hand + 1}`, ['next'], 'next');
      const last = v.lastTrick!;
      return {
        sides,
        prompt: `${what} ${watching ? `{${winner}'s} team` : winner === us ? 'Us' : 'Them'} ${gain}`,
        a11y: {
          label: `${called} and took ${tricks(s.took)}, so ${side(winner)} scored ${pts(s.change[winner])}`,
          about: [`game to ${v.target}`],
        },
        parts: [
          { a11y: 'Last trick', table: { trick: last.plays, winner: last.winner } },
          ...(result ? [] : [next.part]),
        ],
        moves: [
          { to: 'next:next', move: ['next'], a11y: { label: 'Start the next hand', icon: 'yes' } },
        ],
      };
    }

    const preview = trump ?? (v.phase === 'order' ? up : null);
    const cards = sortHand(v.cards, {
      ...(preview ? r.RULES[preview] : {}),
      suits: preview ? [preview, ...ORDER.filter((s) => s !== preview)] : ORDER,
    });
    const bower = (c: PlayingCard, t: Suit) =>
      r.RULES[t].power(c) === 16 ? 'right' : r.RULES[t].power(c) === 15 ? 'left' : undefined;
    const face = (card: PlayingCard): MiniFace | PlayingCard => {
      if (!trump) return card;
      const rules = r.RULES[trump];
      const b = bower(card, trump);
      return {
        card,
        sub: b && 'Bower',
        a11y: {
          value: rules.power(card),
          thing: b,
          about: [
            b === 'left'
              ? `trump, counts as ${suitName(trump)}`
              : rules.suit(card) === trump && 'trump',
          ],
        },
      };
    };
    const hand = (most = 5): MiniPart[] =>
      watching || out === me ? [] : [{ a11y: 'Your hand', hand: { cards: cards.map(face), most } }];

    if (v.phase === 'play' && trump) {
      const rules = r.RULES[trump];
      const best = trickWinner(v.trick, rules);
      const size = v.alone ? 3 : 4;
      const t = miniTrick(
        { ...ctx, seats: size },
        {
          hand: cards,
          trick: v.trick,
          play: (card) => ['play', card],
          rules,
          legal: r.legal(cards, v.trick, trump),
          most: 5,
          last: v.lastTrick,
          about: (card, wins) => {
            const b = bower(card, trump);
            const closes = v.trick.length + 1 === size;
            const makers = r.teamOf(v.maker!);
            return [
              b === 'left' && `counts as ${suitName(trump)}`,
              !!best &&
                best.seat === mate &&
                (wins ? 'beats your partner' : 'your partner is winning'),
              closes &&
                wins &&
                makers === us &&
                took(us) === 2 &&
                'the third trick, makes your contract',
              closes && wins && makers !== us && took(us) === 2 && 'the third trick, euchres them',
            ];
          },
        },
      );
      const [table] = t.parts;
      return {
        ...t,
        sides,
        prompt:
          out === me && !watching
            ? `{${v.maker}} is playing alone`
            : small && t.prompt
              ? `${title(trump)}: ${t.prompt}`
              : t.prompt,
        a11y: {
          label: `${called}. ${tally}`,
          about: [
            (t.a11y as string | undefined) ?? false,
            v.trick.length > 0 && `${suitName(rules.suit(v.trick[0].card))} led`,
            partner,
          ],
        },
        parts: [progress, table, ...hand()],
        moves: (t.moves as MiniTap[]).map((m) => {
          const b = bower(cards[Number(String(m.to).slice(5))], trump);
          return b ? { ...m, a11y: { ...(m.a11y as MiniA11y), thing: b } } : m;
        }),
      };
    }

    if (v.phase === 'discard' && trump) {
      const rules = r.RULES[trump];
      return {
        sides,
        prompt: myTurn ? 'Choose a card to discard' : `{${v.dealer}} is discarding`,
        a11y: { label: `${called}. {${v.dealer}} picked up the ${name(v.up)}`, about: [partner] },
        parts: [
          progress,
          {
            optional: true,
            a11y: 'Trump',
            table: {
              look: 'row',
              piles: [
                {
                  card: v.up,
                  label: 'Picked up',
                  seat: v.dealer,
                  a11y: `{${v.dealer}} picked up the ${name(v.up)}`,
                },
              ],
            },
          },
          ...hand(6),
        ],
        moves: cards.map((card, i): MiniTap => {
          const suit = rules.suit(card);
          return {
            to: `hand:${i}`,
            move: ['discard', card],
            a11y: {
              label: `Discard the ${name(card)}`,
              icon: 'discard',
              about: [
                suit !== trump &&
                  cards.filter((c) => rules.suit(c) === suit).length === 1 &&
                  `leaves you with no ${suitName(suit)}`,
                card === v.up && 'just picked up',
              ],
            },
          };
        }),
      };
    }

    // Choosing trump.
    const first = v.phase === 'order';
    const forced = r.mustName(v);
    const dealer = v.dealer === me ? 'you' : v.dealer === mate ? 'your partner' : 'an opponent';
    const held = (s: Suit) => r.trumpsIn(cards, s);
    const make = (s: Suit, to: string, alone: boolean, label?: string): MiniTap => {
      const picks = first && !(alone && v.dealer === mate);
      const a11y: MiniA11y = {
        label: `${first ? (v.dealer === me ? `Pick up for ${suitName(s)}` : `Order up ${suitName(s)}`) : `Call ${suitName(s)}`}${alone ? ' alone' : ''}`,
        thing: alone ? 'alone' : first ? 'order' : 'call',
        value: held(s),
        about: [
          `you hold ${held(s)} trump`,
          picks &&
            (v.dealer === me ? `you take the ${name(v.up)}` : `${dealer} gets the ${name(v.up)}`),
          !alone && 'your team needs three tricks',
        ],
      };
      return {
        to,
        move: ['make', [s, alone]],
        label,
        mark: label ? MINI_SUITS[s] : undefined,
        a11y,
      };
    };
    const items: MiniChoice[] = [];
    const moves: MiniTap[] = [];
    const others = ORDER.filter((s) => s !== up);
    if (first) {
      items.push({
        id: 'order',
        label: v.dealer === me ? 'Pick up' : 'Order up',
        mark: MINI_SUITS[up],
        main: true,
      });
      items.push({ id: 'pass', label: 'Pass' });
      items.push({ id: 'alone', label: 'Go alone' });
      moves.push(make(up, 'call:order', false), make(up, 'call:alone', true));
    } else {
      for (const s of others) {
        items.push({
          id: `s${s}`,
          label: title(s),
          mark: MINI_SUITS[s],
        });
        moves.push(make(s, `call:s${s}`, false));
      }
      if (!forced) items.push({ id: 'pass', label: 'Pass' });
      items.push({ id: 'alone', label: 'Go alone' });
      for (const s of others)
        moves.push({ ...make(s, `call:alone`, true, title(s)), ask: 'Go alone in which suit?' });
    }
    if (!forced)
      moves.push({
        to: `call:pass`,
        move: ['pass'],
        a11y: {
          label: 'Pass',
          thing: 'pass',
          about: [
            first && v.dealer === me && 'turns the card down and starts the second round',
            !first && (me + 1) % 4 === v.dealer && 'the dealer must then name trump',
          ],
        },
      });

    const passed = r.SEATS.filter((i) => v.passed[i]);
    const parts: MiniPart[] = [
      {
        optional: true,
        a11y: 'Players',
        roster: {
          look: 'strip',
          players: [1, 2, 3, 0].map((k) => {
            const seat = (me + k) % 4;
            const tag = v.passed[seat]
              ? 'Pass'
              : seat === v.dealer
                ? 'Dealer'
                : seat === mate && !watching
                  ? 'Partner'
                  : '';
            return {
              seat,
              tag: tag || undefined,
              on: seat === v.turn,
              a11y: {
                label: `{${seat}}${tag ? `, ${tag.toLowerCase()}` : ''}`,
                about: [
                  !watching && seat === mate && tag !== 'Partner' && 'your partner',
                  seat === v.dealer && tag !== 'Dealer' && 'dealer',
                ],
              },
            };
          }),
        },
      },
    ];
    if (first)
      parts.splice(0, 1, {
        optional: myTurn && small,
        a11y: 'Turned-up card',
        table: {
          look: 'row',
          piles: [
            {
              card: v.up,
              seat: v.dealer,
              label: watching ? 'Dealer' : `${held(up)} trump`,
              a11y: {
                label: `Turned up: ${name(v.up)}, {${v.dealer}} dealt`,
                value: held(up),
                about: [!watching && `you hold ${held(up)} trump in ${suitName(up)}`],
              },
            },
          ],
        },
      });
    if (myTurn) {
      if (!first) parts.pop();
      parts.push({
        id: 'call',
        a11y: 'Choose trump',
        choices: { items, cols: first ? 3 : 2, look: 'buttons' },
      });
    } else if (!first)
      parts.push({
        a11y: 'Turned-down card',
        table: {
          look: 'row',
          piles: [
            {
              card: { back: true },
              seat: v.dealer,
              label: `${title(up)} out`,
              a11y: `${title(up)} were turned down`,
            },
          ],
        },
      });
    parts.push(...hand());
    return {
      sides,
      prompt: !myTurn
        ? `{${v.turn}} is deciding`
        : first
          ? v.dealer === me
            ? `Pick up for ${suitName(up)} trump?`
            : `${title(up)} trump? ${v.dealer === mate ? 'Partner' : 'Opponent'} gets the card`
          : forced
            ? 'You must name trump'
            : `Name trump. ${title(up)} are out`,
      a11y: {
        label: first
          ? `Choosing trump. The ${name(v.up)} is turned up and {${v.dealer}} dealt`
          : `Second round of choosing trump. ${title(up)} were turned down`,
        about: [
          passed.length > 0 && `${passed.map((i) => `{${i}}`).join(', ')} passed`,
          partner,
          `game to ${v.target}`,
        ],
      },
      parts,
      moves,
    };
  },
});
