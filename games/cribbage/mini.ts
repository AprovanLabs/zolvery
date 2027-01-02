import {
  aceLow,
  cardName,
  defineMini,
  type MiniFace,
  type MiniMove,
  type MiniPart,
  miniButton,
  type PlayingCard,
  pipValue,
  rankLabel,
} from 'zolvery';
import { open, type Peg, playable, type View } from './rules';
import { type Combo, count, pegged, sum } from './score';

const low = (c: PlayingCard) => cardName(c).toLowerCase();
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const face = (card: PlayingCard): MiniFace => ({ card, a11y: { value: aceLow(card) } });

/** "2 fifteens for 4, pair for 2" */
function told(combos: Combo[]) {
  const by = new Map<string, [number, number]>();
  for (const c of combos) {
    const [n, p] = by.get(c.label) ?? [0, 0];
    by.set(c.label, [n + 1, p + c.points]);
  }
  const out = [...by]
    .map(([l, [n, p]]) => `${n > 1 ? `${n} ${l.toLowerCase()}s` : l.toLowerCase()} for ${p}`)
    .join(', ');
  return out.length <= 100 ? out : `${out.slice(0, 96).replace(/,[^,]*$/, '')}…`;
}

export default defineMini<View>({
  watch: false,
  scored: true,
  accent: 'clay',
  things: {
    crib: { icon: 'discard', aliases: ['toss', 'throw', 'lay away', 'put in the crib'] },
    starter: { aliases: ['cut', 'turn up'], about: ['counts with every hand'] },
  },
  view(v, { me, myTurn, result, watching, settings, room }) {
    const them = 1 - me;
    const hints = settings.hints !== false;
    const small = room === 'watch';
    const crib = `{${v.dealer}'s} crib`;
    const board: MiniPart = {
      id: 'pegs',
      optional: true,
      a11y: `Pegboard to ${v.target}`,
      stats: [me, them].map((s) => ({
        value: v.scores[s],
        of: v.target,
        look: 'meter' as const,
        tone: s,
        a11y: {
          label: `{${s}} at ${v.scores[s]} of ${v.target}`,
          about: [`${v.target - v.scores[s]} to go`],
        },
      })),
    };
    const goal = `first to ${v.target} wins`;
    const starter = v.starter;
    const starterSaid = starter ? `starter is the ${low(starter)}` : '';

    if (v.phase === 'show') {
      const next = miniButton('Next hand', ['next'], 'next', {
        label: 'Deal the next hand',
        about: [`{${1 - v.dealer}} {${1 - v.dealer}:get|gets} the crib next`],
      });
      const parts: MiniPart[] = [
        board,
        small
          ? {
              a11y: 'Hands counted',
              stats: v.shown.map((h) => ({
                label: h.crib ? 'Crib' : h.seat === me && !watching ? 'You' : 'Them',
                value: h.points,
                a11y: {
                  label: `{${h.seat}'s} ${h.crib ? 'crib' : 'hand'}, ${pts(h.points)}`,
                  about: [told(h.combos) || 'nothing scored'],
                },
              })),
            }
          : {
              a11y: 'Hands counted',
              table: {
                look: 'rows',
                deep: 5,
                piles: v.shown.map((h) => ({
                  seat: h.seat,
                  value: h.points,
                  label: h.crib ? 'Crib' : 'Hand',
                  cards: [...h.cards.map(face), { ...face(starter!), tone: 'accent' }],
                  a11y: {
                    label: `{${h.seat}'s} ${h.crib ? 'crib' : 'hand'}, ${pts(h.points)}`,
                    about: [told(h.combos) || 'nothing scored'],
                  },
                })),
              },
            },
      ];
      if (myTurn) parts.push(next.part);
      const got = (s: number) => v.shown.reduce((n, h) => n + (h.seat === s ? h.points : 0), 0);
      return {
        prompt: result
          ? undefined
          : watching
            ? `{${me}} ${got(me)}, {${them}} ${got(them)}`
            : `You counted ${got(me)}, {${them}} ${got(them)}`,
        a11y: {
          label: `{${me}} counted ${got(me)} and {${them}} counted ${got(them)}`,
          about: [starterSaid, !result && goal],
        },
        parts,
        moves: next.moves,
      };
    }

    const hand: MiniPart[] = watching
      ? []
      : [
          {
            a11y: 'Your hand',
            hand: { cards: v.cards.map(face), most: v.phase === 'crib' ? 6 : 4 },
          },
        ];

    if (v.phase === 'crib') {
      const inCrib = v.laid.filter(Boolean).length * 2;
      const parts: MiniPart[] = [board];
      const moves: MiniMove[] = [];
      if (!small || !myTurn)
        parts.push({
          a11y: 'Table',
          table: {
            look: 'row',
            piles: [
              { id: 'starter', card: { back: true }, label: 'Starter', a11y: 'Starter, face down' },
              {
                id: 'box',
                card: v.gave[1] ? face(v.gave[1]) : inCrib ? { back: true } : null,
                count: inCrib || undefined,
                seat: v.dealer,
                label: watching ? 'Crib' : v.dealer === me ? 'Your crib' : 'Their crib',
                a11y: {
                  label: `${crib}, ${inCrib} cards`,
                  about: ['an extra hand that scores for its owner'],
                },
              },
            ],
          },
        });
      parts.push(...hand);
      if (myTurn) {
        parts.push({
          a11y: 'Actions',
          choices: { items: [{ id: 'crib', label: 'Put in crib', main: true }] },
        });
        const sets = v.cards.flatMap((a, i) =>
          v.cards.slice(i + 1).map((b, k) => {
            const kept = v.cards.filter((c) => c !== a && c !== b);
            const combos = hints ? count(kept, null) : [];
            const n = sum(combos);
            return {
              set: [`hand:${i}`, `hand:${i + 1 + k}`],
              move: ['lay', [a, b]] as [string, PlayingCard[]],
              label: hints ? `Put in crib · keep ${n}` : undefined,
              a11y: {
                label: `Put the ${low(a)} and ${low(b)} in the crib`,
                value: hints ? n : undefined,
                about: hints ? [`keeps ${pts(n)} before the cut`, told(combos)] : [],
              },
            };
          }),
        );
        moves.push({
          pick: {
            submit: 'choices:crib',
            sets,
            a11y: {
              label: `Put two cards in ${crib}`,
              thing: 'crib',
              about: [
                v.dealer === me ? 'the crib scores for you' : 'the crib scores for your opponent',
              ],
            },
          },
        });
      }
      return {
        prompt: myTurn
          ? `Choose two cards for ${crib}`
          : watching
            ? `${crib}`
            : 'Waiting for the crib',
        a11y: { label: `Hand ${v.hand + 1}. This is ${crib}`, about: [goal] },
        parts,
        moves,
      };
    }

    const last: Peg | undefined = v.pegs[v.pegs.length - 1];
    const seq = open(v.pegs).map((p) => p.card);
    const total = last && !last.closed ? last.count : 0;
    const run = last ? v.pegs.filter((p) => p.round === last.round) : [];
    const can = myTurn ? playable(v.cards, total) : [];
    const final = v.cards.length === 1 && v.left[them] === 0;
    const moves: MiniMove[] = v.cards.flatMap((c, i) => {
      if (!can.includes(c)) return [];
      const n = total + pipValue(c);
      const combos = hints ? pegged([...seq, c]) : [];
      const got = sum(combos);
      return [
        {
          to: `hand:${i}`,
          move: ['play', c] as [string, PlayingCard],
          a11y: {
            label: `Play the ${low(c)}`,
            about: [
              `makes ${n}`,
              combos.length > 0 && `scores ${told(combos)}`,
              hints && final && n < 31 && 'last card for 1',
              hints && got > 0 && v.scores[me] + got >= v.target && 'wins the game',
            ],
          },
        },
      ];
    });

    const scored = last?.combos.length ? told(last.combos) : '';
    const news = last
      ? `{${last.seat}} played ${rankLabel(last.card)}${scored ? `. ${cap(scored)}` : ''}`
      : starter?.[0] === 'J'
        ? `Jack cut. {${v.dealer}} {${v.dealer}:score|scores} 2`
        : '';
    let prompt: string | undefined = news;
    if (result) prompt = news || undefined;
    else if (myTurn) {
      if (!last) prompt = news || 'Lead the first card';
      else if (last.closed) prompt = `${cap(scored)}. New count`;
      else if (last.seat === me)
        prompt = `${scored ? `${cap(scored)}. ` : v.left[them] ? `{${them}} {${them}:say|says} go. ` : ''}Play again`;
    }
    const shownCount = last ? last.count : 0;
    const table: MiniPart = small
      ? {
          a11y: 'Count',
          stats: [
            {
              label: 'Count',
              value: total,
              of: 31,
              a11y: {
                label: `Count is ${total}`,
                about: [seq.length > 0 && `played: ${seq.map(rankLabel).join(', ')}`],
              },
            },
          ],
        }
      : {
          a11y: 'Table',
          table: {
            look: 'rows',
            deep: 5,
            piles: [
              {
                id: 'starter',
                label: 'Starter',
                cards: [face(starter!)],
                a11y: `Starter, the ${low(starter!)}`,
              },
              {
                id: 'count',
                label: 'Count',
                value: shownCount,
                cards: run.map((p) => ({ ...face(p.card), dim: last!.closed })),
                a11y: {
                  label: last?.closed ? `Last count ended at ${shownCount}` : `Count is ${total}`,
                },
              },
            ],
          },
        };
    return {
      prompt,
      a11y: {
        label: `The count is ${total} of 31`,
        about: [
          last && `{${last.seat}} played the ${low(last.card)}`,
          scored,
          starterSaid,
          `${crib}. {${them}} {${them}:have|has} ${v.left[them]} left to play`,
        ],
      },
      parts: [board, table, ...hand],
      moves,
    };
  },
});
