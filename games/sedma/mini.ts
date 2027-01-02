import {
  cardName,
  defineMini,
  judgeTrick,
  type MiniPart,
  miniButton,
  miniTrick,
  type PlayingCard,
  rankLabel,
  teamOf,
} from 'zolvery';
import { deciding, HAND, legal, pot, RULES, type View, worth } from './rules';

const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const beaters = (led: PlayingCard) =>
  led[0] === '7' ? 'a 7' : `${'A8'.includes(led[0]) ? 'an' : 'a'} ${rankLabel(led)} or a 7`;

export default defineMini<View>({
  watch: false,
  scored: true,
  players: 2,
  settings: { goal: 'one' },
  accent: 'sea',
  things: {
    stop: { icon: 'keep', aliases: ['stop', 'end the trick', 'pass', 'take it', 'let it go'] },
  },
  view(v, ctx) {
    const { me, watching } = ctx;
    const pairs = v.seats === 4;
    const us = teamOf(me);
    const them = 1 - us;
    const mate = (me + 2) % 4;
    const partner = pairs && !watching && `{${mate}} is your partner`;
    const sides = pairs
      ? v.left.map((_, seat) => ({
          seat,
          a11y: {
            about: [
              !watching && seat === mate && 'your partner',
              !watching && teamOf(seat) !== us && 'opponent',
            ],
          },
        }))
      : undefined;
    const side = (s: number) =>
      !pairs ? `{${s}}` : watching ? `{${s}'s} team` : s === us ? 'your team' : 'the other team';
    const tally = `Card points: ${side(us)} ${v.taken[us]}, ${side(them)} ${v.taken[them]}`;
    const last = v.done[v.done.length - 1];
    const progress: MiniPart = {
      optional: true,
      a11y: 'This hand',
      stats: [
        ...(v.goal > 1
          ? [
              {
                label: watching ? 'Cards' : pairs ? 'Us' : 'You',
                value: watching ? `${v.taken[us]}–${v.taken[them]}` : v.taken[us],
                a11y: watching ? tally : `${side(us)}: ${v.taken[us]} card points`,
              },
              ...(watching
                ? []
                : [
                    {
                      label: 'Them',
                      value: v.taken[them],
                      a11y: `${side(them)}: ${v.taken[them]} card points`,
                    },
                  ]),
            ]
          : []),
        {
          label: 'Deck',
          value: v.stock,
          a11y: { label: `${v.stock} cards left in the deck`, value: v.stock },
        },
      ],
    };

    if (v.over) {
      const h = v.history[v.history.length - 1];
      const next = miniButton('Next hand', ['next'], 'next', {
        label: 'Start the next hand',
        icon: 'yes',
      });
      const who = !pairs
        ? `{${h.side}}`
        : watching
          ? `{${h.side}'s} team`
          : h.side === us
            ? 'Your team'
            : 'The other team';
      const said = `${who} won ${v.goal > 1 ? pts(h.points) : 'the hand'}`;
      return {
        sides,
        prompt: said,
        a11y: {
          label: said,
          about: [
            tally,
            h.points === 3 && 'by taking every trick',
            h.points === 2 && 'by taking all 90 card points',
            v.goal > 1 && `first to ${v.goal} wins`,
          ],
        },
        parts: [
          { a11y: 'Last trick', table: { trick: last.plays, winner: last.winner } },
          progress,
          ...(ctx.result ? [] : [next.part]),
        ],
        moves: next.moves,
      };
    }

    const led = v.trick[0]?.card;
    const best = judgeTrick(v.trick, RULES);
    const ours = !!best && teamOf(best.seat) === us;
    const stake = pot(v.trick);
    const final = !v.stock && v.left[v.leader] === (led ? 0 : 1);
    const choosing = deciding(v);
    const t = miniTrick(ctx, {
      hand: v.cards,
      trick: v.trick,
      play: (card) => ['play', card],
      rules: RULES,
      legal: legal(v.cards, v),
      most: HAND,
      last,
      about: (card) => [
        worth(card) > 0 && 'worth 10 points',
        card[0] === '7' && 'sevens beat any card',
        choosing && 'keeps the trick going for another round',
        pairs && ours && !choosing && 'your partner is winning',
      ],
    });
    let prompt = t.prompt;
    const parts = [progress, ...t.parts];
    const moves = [...t.moves];
    if (ctx.myTurn && !ctx.result && led) {
      if (choosing) {
        prompt = ours
          ? `Take it, or keep going with ${beaters(led)}`
          : `Fight back with ${beaters(led)}, or let it go`;
        const stop = miniButton(ours ? 'Take it' : 'Let it go', ['stop'], 'stop', {
          label: ours ? 'End the trick and take it' : 'End the trick and let it go',
          about: [stake > 0 && `${stake} points in the trick`, !ours && `{${best!.seat}} takes it`],
        });
        parts.push(stop.part);
        moves.push(...stop.moves);
      } else
        prompt = ours
          ? 'Your partner has it. Play any card'
          : `${beaters(led).replace('a', 'A')} wins it`;
    } else if (ctx.myTurn && !ctx.result && final) prompt = 'Last trick, worth 10 extra';
    return {
      ...t,
      sides,
      prompt,
      parts,
      moves,
      a11y: {
        label: tally,
        about: [
          t.a11y as string | undefined,
          !!led && `led with the ${cardName(led).toLowerCase()}`,
          !!led && `${stake} points in the trick`,
          final && 'the last trick is worth 10 extra',
          partner,
        ],
      },
    };
  },
});
