import {
  aceLow,
  cardName,
  defineMini,
  type MiniFace,
  type MiniMove,
  type MiniPart,
  type MiniTone,
  miniButton,
  type PlayingCard,
  sortHand,
  without,
} from 'zolvery';
import { deadwood, idOf } from './melds';
import { BONUS, KNOCK, kept, layout, type Scored, type Shown, type Turn, type View } from './rules';

const low = (c: PlayingCard) => cardName(c).toLowerCase();
const sorted = (cards: readonly PlayingCard[]) => sortHand(cards, { low: true, power: aceLow });
const left = (cards: readonly PlayingCard[]) => deadwood(cards.map(idOf));
const TINTS: MiniTone[] = ['good', 'accent'];

const meldName = (m: PlayingCard[]) =>
  m[0][0] === m[1][0]
    ? `set of ${low(m[0]).split(' ')[0].replace(/x$/, 'xe')}s`
    : `run from ${low(m[0]).split(' ')[0]} to ${low(m[m.length - 1])}`;

function order(h: Shown) {
  return [...h.melds.flat(), ...sorted(h.dead)];
}

function faces(h: Shown, laid: PlayingCard[] = [], drew?: PlayingCard | null): MiniFace[] {
  const out: MiniFace[] = [];
  h.melds.forEach((m, i) => {
    const name = meldName(m);
    for (const card of m) {
      const off = laid.includes(card);
      out.push({
        card,
        tone: off ? 'hold' : TINTS[i % 2],
        a11y: {
          value: aceLow(card),
          about: [`in a ${name}`, off && 'laid off', card === drew && 'just drawn'],
        },
      });
    }
  });
  for (const card of sorted(h.dead))
    out.push({
      card,
      a11y: { value: aceLow(card), about: ['deadwood', card === drew && 'just drawn'] },
    });
  return out;
}

function told(t: Turn | undefined) {
  if (!t) return '';
  const who = `{${t.seat}}`;
  if (t.passed) return `${who} passed`;
  if (!t.card) return t.took ? `${who} took the ${low(t.took)}` : `${who} drew a card`;
  return t.took
    ? `${who} took the ${low(t.took)} and threw the ${low(t.card)}`
    : `${who} threw the ${low(t.card)}`;
}

function outcome(s: Scored): [string, string] {
  const { kind, knocker, winner, points, hands } = s;
  if (knocker === null || winner === null) return ['The stock ran out', 'nobody knocked'];
  const diff = Math.abs(hands[0].points - hands[1].points);
  const won = `{${winner}} {${winner}:score|scores} ${points}`;
  const k = hands[knocker].points;
  if (kind === 'gin') return [`Gin! ${won}`, `${diff} deadwood plus ${BONUS} bonus`];
  if (kind === 'undercut')
    return [`Undercut! ${won}`, `{${knocker}} knocked with ${k}. ${diff} plus ${BONUS} bonus`];
  return [
    `{${knocker}} knocked and scored ${points}`,
    `${k} deadwood against ${hands[1 - knocker].points}`,
  ];
}

export default defineMini<View>({
  accent: 'sea',
  things: {
    stock: { icon: 'draw', aliases: ['stock', 'deck', 'draw pile'] },
    pile: { icon: 'draw', aliases: ['discard pile', 'upcard', 'take the card'] },
    knock: { icon: 'score', aliases: ['knock', 'go down', 'end the hand'] },
    gin: { icon: 'score', aliases: ['gin', 'go gin', 'knock'], about: [`${BONUS} point bonus`] },
  },
  view(v, { me, myTurn, result, watching, room }) {
    const them = 1 - me;
    const small = room === 'watch';
    const score = v.target || v.scored ? { scores: v.scores, unit: 'points' } : {};
    const goal = v.target ? `hand ${v.hand + 1}, first to ${v.target} wins` : '';

    if (v.scored) {
      const s = v.scored;
      const [title, why] = outcome(s);
      const next = miniButton(`Deal hand ${v.hand + 2}`, ['next'], 'next', {
        label: 'Deal the next hand',
        about: [`{${v.dealer}} {${v.dealer}:go|goes} first`],
      });
      const parts: MiniPart[] = [
        small
          ? {
              a11y: 'Deadwood',
              stats: [me, them].map((seat) => ({
                label: watching ? undefined : seat === me ? 'You' : 'Them',
                value: s.hands[seat].points,
                tone: seat,
                a11y: `{${seat}} had ${s.hands[seat].points} deadwood`,
              })),
            }
          : {
              a11y: 'Both hands',
              table: {
                look: 'rows',
                deep: 10,
                piles: [them, me].map((seat) => {
                  const h = s.hands[seat];
                  return {
                    seat,
                    value: h.points,
                    label: seat === s.knocker ? (s.kind === 'gin' ? 'Gin' : 'Knocked') : 'Deadwood',
                    cards: faces(h, s.laid),
                    a11y: {
                      label: `{${seat}} had ${h.points} deadwood`,
                      about: [
                        seat === s.knocker && (s.kind === 'gin' ? 'went gin' : 'knocked'),
                        seat !== s.knocker &&
                          s.laid.length > 0 &&
                          `laid off ${s.laid.length} card${s.laid.length === 1 ? '' : 's'}`,
                      ],
                    },
                  };
                }),
              },
            },
      ];
      if (!result && myTurn) parts.push(next.part);
      return {
        ...score,
        prompt: title,
        a11y: { label: why[0].toUpperCase() + why.slice(1), about: [!result && goal] },
        parts,
        moves: next.moves,
      };
    }

    const top: PlayingCard | undefined = v.pile[v.pile.length - 1];
    const last: Turn | undefined = v.turns[v.turns.length - 1];
    const news = told(last);
    const mine = layout(v.cards);
    const cards = order(mine);
    const draws = v.stock - 2;
    const moves: MiniMove[] = [];
    const acts: MiniPart[] = [];
    let prompt = news;
    let least = mine.points;

    if (myTurn && v.phase === 'offer') {
      const withIt = left([...v.cards, top]);
      if (!small)
        acts.push({
          a11y: 'First card',
          choices: {
            cols: 2,
            items: [
              { id: 'pile', label: 'Take card', main: true },
              { id: 'pass', label: 'Pass' },
            ],
          },
        });
      moves.push(
        {
          to: small ? 'table:pile' : 'choices:pile',
          move: ['draw', 'pile'],
          a11y: {
            label: `Take the ${low(top)}`,
            thing: 'pile',
            about: [`deadwood goes from ${mine.points} to ${withIt} before you discard`],
          },
        },
        {
          to: small ? 'table:stock' : 'choices:pass',
          move: ['pass'],
          a11y: {
            label: 'Pass',
            about: [
              me === v.dealer
                ? `{${them}} must draw from the stock`
                : `{${them}} may take it instead`,
            ],
          },
        },
      );
      prompt = last ? `${news}. Take it or pass?` : 'Take the first card or pass?';
    } else if (myTurn && v.phase === 'draw') {
      const stock = {
        label: 'Draw from the stock',
        thing: 'stock',
        about: [draws <= 3 && `${draws} draw${draws === 1 ? '' : 's'} left in the hand`],
      };
      if (v.forced) {
        moves.push({ auto: ['draw', 'stock'], to: 'table:stock', a11y: stock });
        prompt = small ? 'Draw a card' : 'Both passed. Draw from the stock';
      } else {
        moves.push({ to: 'table:stock', move: ['draw', 'stock'], a11y: stock });
        if (top)
          moves.push({
            to: 'table:pile',
            move: ['draw', 'pile'],
            a11y: {
              label: `Take the ${low(top)}`,
              thing: 'pile',
              about: [
                `deadwood goes from ${mine.points} to ${left([...v.cards, top])} before you discard`,
              ],
            },
          });
        prompt = small || !news ? 'Draw a card' : last.took ? news : `${news}. Draw`;
      }
    } else if (myTurn && v.phase === 'discard') {
      const barred = kept(v);
      const after = cards.map((c) => (c === barred ? 999 : left(without(v.cards, c))));
      least = Math.min(...after);
      const can = cards.flatMap((_, i) => (after[i] <= KNOCK ? [i] : []));
      cards.forEach((c, i) => {
        if (c === barred) return;
        moves.push({
          to: `hand:${i}`,
          move: ['discard', c],
          a11y: {
            label: `Discard the ${low(c)}`,
            icon: 'discard',
            value: after[i],
            about: [`leaves ${after[i]} deadwood`, draws <= 0 && 'ends the hand in a draw'],
          },
        });
      });
      if (can.length) {
        const gin = least === 0;
        const one = can.length === 1;
        acts.push({
          a11y: 'Actions',
          choices: {
            items: [
              {
                id: gin ? 'gin' : 'knock',
                label: gin ? 'Go gin' : one ? `Knock with ${least}` : 'Knock',
                main: true,
              },
            ],
          },
        });
        const btn = gin ? 'choices:gin' : 'choices:knock';
        for (const i of can)
          moves.push({
            ...(one
              ? { to: btn }
              : { from: btn, to: `hand:${i}`, ask: 'Pick the card to discard' }),
            move: ['knock', cards[i]],
            a11y: {
              label: `${after[i] ? 'Knock' : 'Go gin'}, discarding the ${low(cards[i])}`,
              thing: after[i] ? 'knock' : 'gin',
              value: after[i],
              about: [`ends the hand with ${after[i]} deadwood`],
            },
          });
      }
      prompt = can.length
        ? least === 0
          ? 'Every card fits. You can go gin'
          : 'Knock, or discard a card'
        : draws <= 0
          ? 'Last turn. Discard a card'
          : 'Discard a card';
    }

    const passing = small && myTurn && v.phase === 'offer';
    const parts: MiniPart[] = [];
    if (!watching && !small)
      parts.push({
        optional: true,
        a11y: 'Your deadwood',
        stats: [
          {
            label: 'Deadwood',
            value: least,
            tone: least <= KNOCK ? 'good' : undefined,
            a11y: {
              label: `${least} deadwood`,
              about: [`knock at ${KNOCK} or less`],
            },
          },
          draws <= 6
            ? { label: 'Draws left', value: Math.max(0, draws) }
            : { label: 'Knock at', value: KNOCK, a11y: `You can knock at ${KNOCK} or less` },
        ],
      });
    if (!(small && myTurn && v.phase === 'discard'))
      parts.push({
        a11y: 'Table',
        table: {
          look: 'row',
          piles: [
            {
              id: 'stock',
              card: passing ? { mark: 'cross' } : { back: true },
              count: passing ? undefined : v.stock,
              label: passing ? 'Pass' : 'Stock',
              a11y: passing ? 'Pass' : `Stock, ${v.stock} cards`,
            },
            {
              id: 'pile',
              card: top ?? null,
              label: 'Discards',
              a11y: top ? `Discard pile, ${low(top)} on top` : 'Discard pile, empty',
            },
          ],
        },
      });
    if (!watching)
      parts.push({ a11y: 'Your hand', hand: { cards: faces(mine, [], v.drew), most: 11 } });
    parts.push(...acts);
    return {
      ...score,
      prompt: result ? undefined : prompt,
      a11y: {
        label: watching
          ? `${v.stock} cards in the stock`
          : `You have ${mine.points} deadwood and ${mine.melds.length} meld${mine.melds.length === 1 ? '' : 's'}`,
        about: [
          prompt !== news && news,
          goal,
          draws <= 6 && `${Math.max(0, draws)} draws left before a draw`,
        ],
      },
      parts,
      moves,
    };
  },
});
