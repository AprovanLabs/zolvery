import {
  aceLow,
  cardName,
  defineMini,
  type MiniMove,
  type MiniResolved,
  type MiniTableCommand,
  type MiniTableSaid,
  miniTable,
  miniTableAnswer,
  miniTableTool,
  miniTableWords,
  type PlayingCard,
  rankValue,
  refuse,
  sortHand,
} from 'zolvery';
import {
  arrange,
  extend,
  gain,
  grown,
  type Lay,
  type Meld,
  meldsIn,
  useFor,
  type View,
} from './rules';

const said = (c: PlayingCard) => cardName(c).toLowerCase();
const rankName = (c: PlayingCard) => said(c).split(' ')[0];
const plural = (c: PlayingCard) => (c[0] === '6' ? 'sixes' : `${rankName(c)}s`);
const SUIT: Record<string, string> = { C: 'clubs', D: 'diamonds', H: 'hearts', S: 'spades' };
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const meldName = (m: Meld) =>
  m.run
    ? `${rankName(m.cards[0])} to ${rankName(m.cards[m.cards.length - 1])} of ${SUIT[m.cards[0][1]]}`
    : `set of ${plural(m.cards[0])}`;
const list = (cards: PlayingCard[]) =>
  cards.length > 2
    ? `${cards.slice(0, -1).map(rankName).join(', ')} and ${said(cards[cards.length - 1])}`
    : cards.map(said).join(' and ');

/** Every way to choose `n` of `from`, up to a few. */
function some<T>(from: T[], n: number, most = 8): T[][] {
  if (n === 0) return [[]];
  if (n >= from.length) return n === from.length ? [from] : [];
  const out: T[][] = [];
  for (let i = 0; i <= from.length - n && out.length < most; i++)
    for (const rest of some(from.slice(i + 1), n - 1, most - out.length))
      out.push([from[i], ...rest]);
  return out;
}

export default defineMini<View>({
  voiceOnly: true,
  scored: true,
  view(v, { me, myTurn, result, watching }) {
    const live = myTurn && !result && !watching;
    if (v.scored) {
      const r = v.scored;
      const head = r.out === null ? 'The hand ran out' : `{${r.out}} went out`;
      return {
        prompt: head,
        a11y: watching ? `${head}.` : `${head}. You laid ${r.laid[me]} and held ${r.held[me]}.`,
        parts: [
          { id: 'next', choices: { items: [{ id: 'next', label: `Deal hand ${v.hand + 1}` }] } },
        ],
        moves:
          live && v.phase === 'scored'
            ? [
                {
                  to: 'next:next',
                  move: ['next'],
                  a11y: {
                    label: `Deal hand ${v.hand + 1}`,
                    icon: 'yes',
                    aliases: ['next', 'next hand', 'continue', 'deal', 'ready'],
                  },
                },
              ]
            : [],
      };
    }
    const n = v.news;
    const news =
      n?.card && n.seat !== me
        ? `{${n.seat}} ${n.took > 1 ? `took ${n.took} discards and ` : n.took ? 'took a discard and ' : ''}threw the ${said(n.card)}. `
        : '';
    if (!live) return { a11y: `${news}Hand ${v.hand}.`.trim() };

    const hand = sortHand(v.cards, { low: true });
    const moves: MiniMove[] = [];

    if (v.phase === 'draw') {
      const table = miniTable('Discard pile', { verbs: { take: ['pick up', 'grab', 'dig'] } });
      const stock = table.add({
        find: 'Draw pile',
        label: `Draw pile, ${count(v.stock, 'card')} left`,
      });
      if (v.stock)
        moves.push({
          to: table.at(stock),
          move: ['draw'],
          a11y: {
            label: 'Draw a card',
            icon: 'draw',
            aliases: ['draw', 'draw one', 'draw from the deck', 'take from the deck', 'stock'],
            about: [`${count(v.stock, 'card')} in the draw pile`],
          },
        });
      let usable = 0;
      v.pile.forEach((c, i) => {
        const got = v.pile.slice(i);
        const lay = useFor(c, v.cards.concat(got), v.melds);
        if (!lay) return;
        usable++;
        const k = table.add({ card: c, label: `${cardName(c)} in the discards` });
        const m = grown(v.melds, lay, me)!;
        moves.push({
          to: table.at(k),
          move: ['take', i],
          a11y: miniTableWords(`Take the ${said(c)}`, {
            icon: 'keep',
            about: [
              `takes ${count(got.length, 'card')}`,
              lay.onto < 0
                ? `lays the ${meldName(m)}`
                : `adds it to the ${meldName(v.melds[lay.onto])}`,
              `scores ${gain(v.melds, lay)}`,
            ],
          }),
        });
      });
      if (!v.stock)
        moves.push(
          miniTableTool('End the hand', ['stop'], {
            icon: 'pass',
            aliases: ['end hand', 'finish the hand'],
            ...(usable ? { caution: 'Ends this hand' } : {}),
          }),
        );
      const { part, cues } = table.done();
      return {
        prompt: !v.stock
          ? 'The stock is empty'
          : usable
            ? 'Draw, or take a discard'
            : 'Draw a card',
        a11y: `${news}You hold ${count(hand.length, 'card')}.`,
        parts: [part],
        moves,
        cues,
      };
    }

    const table = miniTable('Your hand and the melds', {
      runs: true,
      verbs: {
        lay: ['lay down', 'meld', 'play', 'put down', 'add', 'lay off', 'extend', 'place', 'build'],
        discard: ['throw', 'throw away', 'toss', 'drop', 'dump', 'get rid of', 'discarding'],
      },
    });
    const cards = hand;
    for (const c of cards) table.add({ card: c, label: cardName(c) });
    const base = cards.length;
    for (const m of v.melds)
      table.add({ meld: m.cards, label: `{${m.owner ?? m.by[0]}'s} ${meldName(m)}` });

    for (const [i, c] of cards.entries())
      moves.push({
        to: table.at(i),
        move: ['discard', c],
        a11y: miniTableWords(`Discard the ${said(c)}`, {
          icon: 'discard',
          about: [cards.length === 1 ? 'goes out' : 'ends your turn'],
        }),
      });

    const resolved = (lay: Lay): MiniResolved => {
      const m = grown(v.melds, lay, me)!;
      const onto = lay.onto < 0 ? null : v.melds[lay.onto];
      return {
        move: ['lay', [lay]],
        targets: [
          ...lay.cards.map((c) => table.at(cards.indexOf(c))),
          ...(onto ? [table.at(base + lay.onto)] : []),
        ],
        a11y: miniTableWords(
          onto
            ? `Add the ${list(lay.cards)} to the ${meldName(onto)}`
            : `Lay down the ${meldName(m)}`,
          {
            icon: 'card',
            about: [
              `scores ${gain(v.melds, lay)}`,
              lay.cards.length === cards.length && 'goes out',
            ],
          },
        ),
      };
    };

    /** The groups of cards that `s` could mean. */
    const options = (s: MiniTableSaid, alone: boolean): PlayingCard[][] => {
      const of = s.of.filter((k) => k < base).map((k) => cards[k]);
      if (!of.length) return [];
      if (s.count) return some(of, s.count);
      if (s.many && alone) {
        const one = of.every((c) => c[0] === of[0][0]);
        if (one) return of.length >= 3 ? [of, ...(of.length === 4 ? some(of, 3) : [])] : [of];
        // "The hearts": each stretch of three or more.
        const out: PlayingCard[][] = [];
        for (const power of [aceLow, rankValue]) {
          const line = of.slice().sort((a, b) => power(a) - power(b));
          let run: PlayingCard[] = [];
          for (const c of [...line, null]) {
            if (c && (!run.length || power(c) === power(run[run.length - 1]) + 1)) run.push(c);
            else {
              if (run.length >= 3 && !out.some((o) => o.join() === run.join())) out.push(run);
              run = c ? [c] : [];
            }
          }
        }
        return out.length ? out : [of];
      }
      return of.map((c) => [c]);
    };

    const resolve = ({ said: s }: MiniTableCommand) => {
      const tail = s[s.length - 1];
      const goal = s.length > 1 && tail.to ? tail : undefined;
      const picks = goal ? s.slice(0, -1) : s;
      if (goal && !goal.of.length) refuse('There is no such meld on the table');
      if (!picks.length) refuse('Say which cards to lay down');
      let groups: PlayingCard[][] = [[]];
      for (const p of picks) {
        const o = options(p, picks.length === 1);
        if (!o.length) refuse("You don't hold those cards");
        const next: PlayingCard[][] = [];
        for (const g of groups)
          for (const more of o)
            if (next.length < 200 && !more.some((c) => g.includes(c))) next.push([...g, ...more]);
        groups = next;
      }
      const targets = goal?.of.length ? goal.of.map((k) => k - base) : v.melds.map((_, j) => j);
      const fresh: Lay[] = [];
      const grownBy: Lay[] = [];
      for (const g of groups) {
        if (g.length > 13) continue;
        if (!goal && arrange(g, () => me)) fresh.push({ cards: g, onto: -1 });
        for (const j of targets) if (extend(v.melds[j], g, me)) grownBy.push({ cards: g, onto: j });
      }
      // A whole set named loosely stands for its parts too.
      const all =
        picks.length === 1 && picks[0].many && !picks[0].count && fresh.length
          ? fresh.slice(0, 1)
          : [...fresh, ...grownBy];
      if (!all.length)
        refuse(
          goal || groups[0]?.length < 3
            ? "That doesn't fit a meld"
            : "Those cards don't make a set or a run",
        );
      return all.slice(0, 6).map(resolved);
    };

    const eg = meldsIn(cards)[0];
    const off = cards.find((c) => v.melds.some((m) => extend(m, [c], me)));
    const sample = eg ?? (off ? [off] : null);
    moves.push(
      miniTableAnswer({
        a11y: { label: 'Lay down cards', icon: 'card', aliases: ['meld', 'lay down'] },
        hint: 'Name the cards, like "three kings" or "4 to 7 of hearts"',
        takes: { verbs: ['lay'], least: 2, ask: 'Which cards?' },
        ...(sample
          ? { sample: { verb: 'lay', said: sample.map((c) => ({ of: [cards.indexOf(c)] })) } }
          : {}),
        resolve,
      }),
    );

    const { part, cues } = table.done();
    return {
      prompt: 'Lay down melds or discard a card',
      a11y: `You hold ${count(cards.length, 'card')} and have laid ${v.laid[me]} points this hand.`,
      parts: [part],
      moves,
      cues,
    };
  },
});
