import { defineMini, type MiniArt, type MiniCell, type MiniMove, type MiniPart } from 'zolvery';
import { GOODS, HIGH, LOTS, LOW, type Lot, possible, profit, RIVALS, tellText } from './sale';

interface Seen {
  at: number;
  pool: number[];
  lot: Omit<Lot, 'limit'>;
  done: (Lot & { bid: number })[];
}

const PRICES = Array.from({ length: HIGH - LOW + 1 }, (_, i) => HIGH - i);
const good = (l: { good: number }) => GOODS[l.good]?.[0] ?? 'Lot';
/** Every good is drawn in the game's accent, as in the full game. */
const art = (l: { good: number }): MiniArt | undefined =>
  GOODS[l.good] && { name: GOODS[l.good][1], tone: 'accent' };
const who = (l: { rival: number }) => RIVALS[l.rival] ?? 'Rival';
const won = (d: Lot & { bid: number }) => d.bid > d.limit;

export default defineMini<Seen>({
  watch: 5,
  accent: 'clay',
  things: {
    buy: { icon: 'bid', aliases: ['bid', 'offer', 'pay'] },
    next: { icon: 'right', aliases: ['continue', 'next'] },
  },
  view(s, { result, room, watching }) {
    const small = room === 'watch';
    const sum = s.done.reduce((n, d) => n + profit(d, d.bid), 0);
    const score = small ? sum : `${sum} profit`;
    const you = watching ? 'Player' : 'You';
    const done = s.done[s.at];
    const { lot } = s;
    const rival = who(lot);
    const name = good(lot);
    const outcome = (d: Lot & { bid: number }) =>
      won(d)
        ? `${you} bought the ${good(d).toLowerCase()} at ${d.bid}, ${profit(d, d.bid)} profit. ${who(d)} would have paid ${d.limit}`
        : `${who(d)} bought the ${good(d).toLowerCase()} at ${d.limit}`;

    if (result || s.done.length >= LOTS) {
      const count = s.done.filter(won).length;
      const perfect = s.done.reduce((n, d) => n + d.worth - d.limit - 1, 0);
      const a11y = {
        label: `Won ${count} of ${LOTS} lots for ${sum} profit`,
        about: [done && outcome(done)],
      };
      if (small)
        return {
          a11y,
          parts: [
            {
              a11y: 'Result',
              stats: [
                { label: 'Profit', value: sum, look: 'prize', tone: 'accent' },
                { label: 'Lots won', value: count, of: LOTS, look: 'prize' },
              ],
            },
          ],
        };
      const cells: MiniCell[] = s.done.flatMap((d) => [
        { art: art(d), a11y: good(d) },
        { text: String(d.bid), a11y: `${good(d)}: ${you.toLowerCase()} bid ${d.bid}` },
        { text: String(d.limit), a11y: `${who(d)}'s price ${d.limit}` },
        won(d)
          ? { text: `+${profit(d, d.bid)}`, tint: 'good', a11y: `Won, ${profit(d, d.bid)} profit` }
          : { text: '0', tint: 'quiet', faint: true, a11y: `Lost to ${who(d)}, no profit` },
      ]);
      const last = !done
        ? ''
        : won(done)
          ? `Last lot +${profit(done, done.bid)}. `
          : `${who(done)} got the last lot. `;
      return {
        a11y,
        prompt: sum === perfect ? 'A perfect day at the sale' : `${last}Perfect bids: ${perfect}`,
        parts: [
          {
            a11y: 'Every lot',
            grid: {
              rows: s.done.length,
              cols: 4,
              wide: 1.7,
              cells,
              clues: { top: ['Lot', you, 'Rival', 'Profit'], left: s.done.map(who) },
            },
          },
        ],
      };
    }

    const seen = s.done.slice(0, s.at).map((d) => d.limit);
    const maybe = possible(lot.tell, s.pool, seen);
    const clue = `${rival} ${maybe.length === 1 ? `pays ${maybe[0]}` : tellText(lot.tell)}`;
    const odds = (p: number) => {
      const k = maybe.filter((v) => v < p).length;
      return k === maybe.length
        ? `always beats ${rival}`
        : k === 0
          ? `${rival} always buys first`
          : `beats ${rival} ${k} ${k === 1 ? 'time' : 'times'} in ${maybe.length}`;
    };
    // As in the full game, prices that can never win are off.
    const bids = (to: (p: number) => string): MiniMove[] =>
      PRICES.filter((p) => p > maybe[maybe.length - 1]).map((p) => ({
        to: to(p),
        move: ['buy', p],
        a11y: {
          label: `Buy at ${p}`,
          thing: 'buy',
          value: p,
          about: [odds(p), `${lot.worth - p} profit if won`],
        },
      }));
    const moves: MiniMove[] = done
      ? [{ to: 'act:next', move: ['next'], a11y: { label: 'Go to the next lot', thing: 'next' } }]
      : bids((p) => `prices:p${p}`);
    const a11y = done
      ? { label: outcome(done) }
      : {
          label: `Lot ${s.at + 1} of ${LOTS}: ${name}, worth ${lot.worth}. ${clue}`,
          about: [
            `${rival} may pay ${maybe.join(', ')}`,
            "your price must be higher than the rival's to win",
          ],
        };
    const next: MiniPart = {
      id: 'act',
      a11y: 'Actions',
      choices: { items: [{ id: 'next', label: 'Next lot', main: true }] },
    };
    const verdict = done
      ? won(done)
        ? `${watching ? 'Sold' : 'Yours'} for ${done.bid}. ${rival} would pay ${done.limit}`
        : `${rival} bought it at ${done.limit}`
      : '';

    if (small) {
      if (done)
        return {
          score,
          a11y,
          prompt: won(done) ? `+${profit(done, done.bid)} profit` : 'No profit',
          moves,
          parts: [
            {
              a11y: 'Prices',
              stats: [
                { art: art(lot), a11y: name },
                { label: you, value: done.bid, tone: won(done) ? 'good' : 'bad' },
                { label: rival, value: done.limit },
              ],
            },
            next,
          ],
        };
      return {
        score,
        a11y,
        prompt: `Worth ${lot.worth}`,
        parts: [
          {
            a11y: clue,
            stats: [
              {
                art: art(lot),
                label: rival,
                value: maybe.join(' '),
                a11y: `${rival} may pay ${maybe.join(', ')}`,
              },
            ],
          },
          {
            id: 'prices',
            a11y: 'Prices to buy at',
            keys: {
              layout: 'pad',
              cols: 5,
              bare: true,
              keys: PRICES.map((p) => ({
                key: String(p),
                tone: maybe.includes(p) ? 'accent' : undefined,
                a11y: {
                  label: `Price ${p}`,
                  about: [maybe.includes(p) && `${rival} might buy here`],
                },
              })),
            },
          },
        ],
        // Keys are named by their price.
        moves: bids((p) => `prices:${p}`),
      };
    }

    const pool: MiniPart = {
      id: 'pool',
      a11y: "What today's rivals will pay",
      grid: {
        rows: 1,
        cols: s.pool.length,
        wide: 1.3,
        clues: { left: ['Rivals'] },
        cells: s.pool.map((v): MiniCell => {
          const text = String(v);
          if (seen.includes(v))
            return { text, tint: 'quiet', faint: true, a11y: `${v}, crossed off` };
          if (done)
            return v === done.limit
              ? { text, tint: 'accent', a11y: `${v}, ${rival}'s price` }
              : { text, a11y: `${v}, still to come` };
          return maybe.includes(v)
            ? { text, tint: 'accent', a11y: `${v}, ${rival} might pay this` }
            : { text, a11y: `${v}, not ${rival}'s price` };
        }),
      },
    };
    const head: MiniPart = {
      a11y: 'This lot',
      stats: [
        { label: 'Lot', value: s.at + 1, of: LOTS },
        { art: art(lot), label: 'Worth', value: lot.worth },
      ],
    };
    if (done)
      return {
        score,
        a11y,
        prompt: verdict,
        parts: [
          head,
          pool,
          {
            id: 'duel',
            a11y: name,
            stats: [
              { label: you, value: done.bid, look: 'prize', tone: won(done) ? 'good' : 'bad' },
              { label: rival, value: done.limit, look: 'prize', tone: 'accent' },
              { label: 'Profit', value: `+${profit(done, done.bid)}`, look: 'prize' },
            ],
          },
          next,
        ],
        moves,
      };
    return {
      score,
      a11y,
      prompt: `${name}: ${clue}`,
      parts: [
        head,
        pool,
        {
          id: 'prices',
          a11y: 'Prices to buy at',
          choices: {
            look: 'buttons',
            cols: 3,
            most: PRICES.length,
            items: PRICES.map((p) => ({
              id: `p${p}`,
              label: String(p),
              value: `+${lot.worth - p}`,
              a11y: { label: `Price ${p}`, value: p },
            })),
          },
        },
      ],
      moves,
    };
  },
});
