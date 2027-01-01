import {
  defineMini,
  MINI_INPUT,
  type MiniCard,
  type MiniChoice,
  type MiniMove,
  type MiniPart,
  type MiniPile,
  type MiniStat,
  type PlayingCard,
} from 'zolvery';
import {
  canDouble,
  canSitOut,
  count,
  HANDS,
  type Player,
  START,
  total,
  type View,
  worth,
} from './table';

const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const face = (card: PlayingCard | null): MiniCard =>
  card === null
    ? { back: true, a11y: 'Face-down card' }
    : { card, a11y: { value: worth(card) === 1 ? 11 : worth(card) } };

function outcome(p: Player, staked: number) {
  if (p.outcome === 'win') return `+${staked}`;
  if (p.outcome === 'push') return 'Push';
  return `−${staked}`;
}
function told(p: Player, staked: number, who: string) {
  if (p.outcome === 'win') return `${who} won ${pts(staked)}`;
  if (p.outcome === 'push') return `${who} tied the dealer`;
  if (p.outcome === 'bust') return `${who} busted and lost ${pts(staked)}`;
  if (p.outcome === 'lose') return `${who} lost ${pts(staked)}`;
  return '';
}

/** One-tap stakes below `most`, spread out when there are many points. */
function quick(most: number, n: number) {
  const all = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000].filter(
    (x) => x < most,
  );
  const from = Math.max(
    0,
    Math.min(
      all.findIndex((x) => x >= most / 20),
      all.length - n,
    ),
  );
  return all.slice(from, from + n);
}

export default defineMini<View>({
  scored: true,
  players: 1,
  accent: 'leaf',
  things: {
    hit: { icon: 'draw', aliases: ['hit me', 'another card', 'twist'] },
    stand: { icon: 'keep', aliases: ['stick', 'stay pat'] },
    double: { icon: 'bid', aliases: ['double down'] },
    stake: { icon: 'bid', aliases: ['bet', 'wager'] },
    allin: { icon: 'bid', aliases: ['all in', 'bet everything', 'stake all'] },
    sitout: { icon: 'pass', aliases: ['skip this hand', 'sit this one out'] },
  },
  view(v, { me, myTurn, seats, result, watching, room }) {
    const small = room === 'watch';
    const live = v.phase === 'play';
    // Spectators follow whoever is playing.
    const shown = watching && live ? v.turn : me;
    const p = v.players[shown];
    const staked = v.staked[shown];
    const who = `{${shown}}`;
    const dealt = v.dealer.length > 0;
    const house = total(v.dealer);
    const mine = count(p.cards);
    const soft = live && mine.soft && mine.total < 21;
    const sum = soft ? `${mine.total - 10}/${mine.total}` : `${mine.total}`;
    const sumSaid = soft ? `${mine.total - 10} or ${mine.total}` : `${mine.total}`;
    const news = live ? '' : told(p, staked, who);
    const dealerSaid = !dealt
      ? ''
      : live
        ? `The dealer shows ${house}`
        : house > 21
          ? `The dealer busted with ${house}`
          : `The dealer had ${house}`;
    const others = v.players.flatMap((_, s) => (s === shown ? [] : [s]));
    const otherSaid = (s: number) => {
      const o = v.players[s];
      if (v.phase === 'stake' && o.stake !== null)
        return o.stake ? `{${s}} staked ${o.stake}` : `{${s}} sat out`;
      if (live)
        return !o.cards.length
          ? `{${s}} sat out`
          : o.outcome === 'bust'
            ? `{${s}} busted`
            : `{${s}} has ${total(o.cards)} on ${v.staked[s]}`;
      return told(o, v.staked[s], `{${s}}`) || (!o.points ? `{${s}} is out of points` : '');
    };

    const parts: MiniPart[] = [];
    const moves: MiniMove[] = [];
    const stats: MiniStat[] = [];
    if (!result) stats.push({ label: 'Hand', value: v.hand, of: HANDS });
    if (live && staked)
      stats.push({ label: 'Stake', value: staked, a11y: `${pts(staked)} staked` });
    if (!live && p.outcome)
      stats.push({
        label: 'Last',
        value: outcome(p, staked),
        tone: p.outcome === 'win' ? 'good' : p.outcome === 'push' ? undefined : 'bad',
        a11y: news,
      });
    if (stats.length) parts.push({ optional: true, a11y: 'Progress', stats });
    if (others.length && !small)
      parts.push({
        optional: true,
        a11y: 'Other players',
        roster: {
          look: 'strip',
          players: others.map((s) => {
            const o = v.players[s];
            const tag =
              v.phase === 'stake' && o.stake !== null
                ? o.stake
                  ? `${o.stake}`
                  : 'Out'
                : live
                  ? o.cards.length
                    ? o.outcome === 'bust'
                      ? 'Bust'
                      : `${total(o.cards)}`
                    : 'Out'
                  : o.outcome
                    ? outcome(o, v.staked[s])
                    : '–';
            return {
              seat: s,
              tag,
              on: live && v.turn === s,
              out: !o.points && !o.stake,
              a11y: otherSaid(s) || `{${s}} has ${pts(o.points)}`,
            };
          }),
        },
      });

    const staking = myTurn && v.phase === 'stake';
    if (dealt) {
      const piles: MiniPile[] = [
        {
          id: 'dealer',
          label: 'Dealer',
          value: house,
          cards: v.dealer.slice(0, 24).map(face),
          a11y: { label: dealerSaid, about: [live && 'one card face down'] },
        },
      ];
      const row = (s: number): MiniPile => {
        const o = v.players[s];
        const c = count(o.cards);
        return {
          id: `p${s}`,
          seat: seats > 1 ? s : undefined,
          label: seats > 1 ? undefined : 'You',
          value: s === shown ? sum : c.total,
          cards: o.cards.slice(0, 24).map(face),
          a11y: {
            label: `{${s}'s} hand, ${s === shown ? sumSaid : c.total}`,
            about: [told(o, v.staked[s], `{${s}}`)],
          },
        };
      };
      if (watching) piles.push(...v.players.flatMap((o, s) => (o.cards.length ? [row(s)] : [])));
      else if (p.cards.length) piles.push(row(shown));
      if (small && !staking)
        parts.push({
          id: 'totals',
          a11y: 'Totals',
          stats: [
            { label: 'Dealer', value: house, a11y: dealerSaid },
            ...(p.cards.length
              ? [{ label: 'You', value: sum, a11y: `{${shown}'s} hand, ${sumSaid}` }]
              : []),
          ],
        });
      else if (!(small && staking))
        parts.push({
          a11y: live ? 'Table' : 'Last hand',
          table: { look: 'rows', piles, most: watching ? piles.length : 2, deep: 5 },
        });
    }

    let prompt: string | undefined = '';
    if (result) prompt = news || undefined;
    else if (staking) {
      const out = canSitOut(v);
      const before =
        v.hand === 1
          ? ''
          : !dealt
            ? 'Nobody played. '
            : p.outcome === 'win'
              ? `You won ${staked}. `
              : p.outcome === 'push'
                ? 'A push. '
                : p.outcome
                  ? `${p.outcome === 'bust' ? 'Bust' : 'Lost'} −${staked}. `
                  : '';
      prompt = `${before}${before ? 'Next stake?' : 'Stake points to deal'}`;
      const max = Math.min(p.points, 99999);
      const items: MiniChoice[] = [];
      const picks = max <= 10 ? [] : quick(p.points, out ? 3 : 4);
      for (const n of picks) {
        items.push({ id: `s${n}`, label: `${n}` });
        moves.push({
          to: `choices:s${n}`,
          move: ['stake', n],
          a11y: { label: `Stake ${pts(n)}`, thing: 'stake', value: n },
        });
      }
      if (max > 10) {
        items.push({ id: 'allin', label: 'All in' });
        moves.push({
          to: 'choices:allin',
          move: ['stake', p.points],
          a11y: {
            label: `Stake all ${pts(p.points)}`,
            value: p.points,
            about: ['everything you have'],
          },
        });
      }
      if (out) {
        items.push({ id: 'sitout', label: 'Sit out' });
        moves.push({
          to: 'choices:sitout',
          move: ['sitOut'],
          a11y: { label: 'Sit out this hand', about: ['keeps your points'] },
        });
      }
      const step = max <= 2001 ? 1 : Math.ceil(max / 2000);
      const min = step === 1 ? 1 : step;
      const start = Math.min(max, Math.max(min, staked || 10));
      parts.push({
        a11y: 'Stake',
        choices: {
          items,
          range:
            small && max > 6
              ? undefined
              : {
                  min,
                  max,
                  step,
                  start,
                  label: 'Stake {n}',
                  move: ['stake', MINI_INPUT],
                  a11y: {
                    label: `Choose a stake from ${min} to ${max}`,
                    thing: 'stake',
                    about: ['a win pays as much as you stake'],
                  },
                },
        },
      });
      if (small && max > 6 && max <= 10) {
        const few = [...new Set([1, Math.ceil(max / 2), max])];
        parts[parts.length - 1] = {
          a11y: 'Stake',
          choices: {
            items: [...few.map((n) => ({ id: `s${n}`, label: `${n}` })), ...items],
          },
        };
        for (const n of few)
          moves.push({
            to: `choices:s${n}`,
            move: ['stake', n],
            a11y: { label: `Stake ${pts(n)}`, thing: 'stake', value: n },
          });
      }
    } else if (live && !watching && !result && p.cards.length) {
      const doubles = canDouble(p, v.left);
      if (myTurn) prompt = doubles ? 'Hit, stand, or double?' : 'Hit or stand?';
      if (myTurn || !small)
        parts.push({
          a11y: 'Actions',
          choices: {
            cols: 3,
            items: [
              { id: 'hit', label: 'Hit', main: true },
              { id: 'stand', label: 'Stand' },
              ...(small && !doubles ? [] : [{ id: 'double', label: 'Double' }]),
            ],
          },
        });
      if (myTurn) {
        const room21 = 21 - mine.total;
        moves.push(
          {
            to: 'choices:hit',
            move: ['hit'],
            a11y: {
              label: 'Hit',
              about: [
                'takes one more card',
                mine.soft
                  ? 'cannot bust, since your ace can count as 1'
                  : room21 < 10 && `a card over ${room21} busts`,
              ],
            },
          },
          {
            to: 'choices:stand',
            move: ['stand'],
            a11y: { label: 'Stand', about: [`keeps ${mine.total} and ends your turn`] },
          },
        );
        if (doubles)
          moves.push({
            to: 'choices:double',
            move: ['double'],
            a11y: {
              label: 'Double',
              about: [`raises your stake to ${staked * 2}`, 'takes exactly one more card'],
            },
          });
      }
    } else if (!watching && !p.points && !p.stake) prompt = "You're out of points";
    else if (v.phase === 'stake')
      prompt = p.stake ? `You staked ${p.stake}` : p.stake === 0 ? 'Sitting this hand out' : news;

    const head = result
      ? dealerSaid || `Everyone started with ${START}`
      : live
        ? `${dealerSaid}. ${p.cards.length ? `${who} {${shown}:have|has} ${sumSaid}` : `${who} sat out`}`
        : `Hand ${v.hand} of ${HANDS}${dealerSaid ? `. ${dealerSaid}` : ''}`;
    return {
      prompt,
      score: seats === 1 ? p.points + (v.phase === 'over' ? 0 : (p.stake ?? 0)) : undefined,
      a11y: {
        label: head,
        about: [
          !result && news,
          seats === 1 && !result && `finish above ${START} to win`,
          ...others.map(otherSaid).filter(Boolean),
        ].slice(0, 5),
      },
      parts,
      moves,
    };
  },
});
