import {
  defineMini,
  type MiniCell,
  type MiniPart,
  type MiniTap,
  miniGrid,
  seatOrder,
} from 'zolvery';
import { bit, holder, maybe, notesOf, open, pairs } from './notes';
import {
  artOf,
  type Card,
  choices,
  GUESS,
  lastRound,
  NONE,
  nameOf,
  RING,
  ROUNDS,
  STALLS,
  type Turn,
  UNSEEN,
  VILLAGERS,
  type View,
} from './rules';

const pair = (a: Card, b: Card) => `${nameOf(b)} at ${nameOf(a)}`;
const list = (cs: Card[]) => cs.map(nameOf).join(', ');

const ALIASES: Record<string, string[]> = {
  honey: ['honey stall', 'bees'],
  flowers: ['flower', 'tulips', 'florist'],
  pottery: ['pots', 'vase', 'jug'],
  cheese: ['cheese stall'],
  books: ['book', 'bookshop'],
  teacup: ['tea stall', 'teacup'],
  toys: ['toy', 'spinning top'],
  cakes: ['cake', 'cupcake', 'bakery'],
  mayor: ['the mayor'],
  farmer: ['the farmer'],
  chef: ['cook', 'the chef'],
  sailor: ['the sailor'],
  painter: ['artist', 'the painter'],
  doctor: ['the doctor'],
  fisher: ['fisherman', 'angler', 'the fisher'],
  jockey: ['rider', 'the jockey'],
  miner: ['the miner'],
  pilot: ['aviator', 'the pilot'],
};

function told(t: Turn) {
  if (t.to === GUESS)
    return `{${t.by}} guessed ${pair(t.stall, t.who)}. ${t.shown ? 'Found it!' : 'Wrong.'}`;
  const what = t.who === UNSEEN ? nameOf(t.stall) : pair(t.stall, t.who);
  const got =
    t.shown === NONE
      ? 'Neither.'
      : t.shown === UNSEEN
        ? 'A card was shown.'
        : `{${t.to}} showed ${nameOf(t.shown)}.`;
  return `{${t.by}} asked {${t.to}} about ${what}. ${got}`;
}

export default defineMini<View>({
  accent: 'leaf',
  lines: 2,
  watch: false,
  things: {
    ...Object.fromEntries(
      [...STALLS, ...VILLAGERS].map((_, i) => [artOf(i), { aliases: ALIASES[artOf(i)] }]),
    ),
    marrow: { label: 'the missing marrow', aliases: ['marrow', 'solve', 'guess'] },
    ask: { icon: 'choose', aliases: ['question', 'inquire'] },
    guess: { icon: 'score', aliases: ['solve', 'accuse', 'answer'] },
  },
  view(v, ctx) {
    const n = v.at.length;
    const me = ctx.watching ? null : ctx.me;
    const k = notesOf(v, me);
    const rivals = me === null ? seatOrder(n) : seatOrder(n, me + 1).slice(0, n - 1);
    const live = ctx.myTurn && me !== null && !v.over && !ctx.result;
    const final = lastRound(v);
    const last: Turn | undefined = v.log[v.log.length - 1];
    let mine: Turn | undefined;
    for (const t of v.log) if (t.by === me) mine = t;
    const left = pairs(k);
    const reach = live && !final ? choices(v) : [];

    // Stalls fill the first two rows around the marrow, villagers the rest.
    const cols = 5;
    const crowd = v.known.length - RING;
    const rows = 2 + Math.ceil(crowd / cols);
    const SOLVE = 9;
    const cellOf = (c: Card) => (c < RING ? c : c + 2);

    const cell = (c: Card): MiniCell => {
      const h = holder(k, c);
      const out = !maybe(k, c);
      const lacks = h < 0 ? rivals.filter((p) => !(k.can[c] & bit(p))) : [];
      const here = c < RING ? seatOrder(n).filter((s) => v.at[s] === c) : [];
      const fact =
        h === n
          ? 'surely hidden'
          : h >= 0
            ? `held by {${h}}`
            : out
              ? 'not hidden'
              : 'may be hidden';
      return {
        // Named on the cell, since rows and columns here mean nothing on the full board.
        a11y: { label: c < RING ? `${nameOf(c)}, stall` : nameOf(c) },
        card: {
          label: nameOf(c),
          art: { name: artOf(c), tone: h >= 0 && h < n ? h : '#c9cfdc' },
          tone: h === n ? 'dark' : h >= 0 ? h : undefined,
          dim: out && h < 0,
          a11y: {
            label: c < RING ? `${nameOf(c)} stall` : nameOf(c),
            thing: artOf(c),
            about: [
              fact,
              lacks.length > 0 && `not held by ${lacks.map((p) => `{${p}}`).join(', ')}`,
              here.length > 0 && `standing here: ${here.map((p) => `{${p}}`).join(', ')}`,
              live && !final && c < RING && !reach.includes(c) && 'out of reach',
            ],
          },
        },
      };
    };

    const grid = miniGrid(
      rows,
      cols,
      (i) => {
        if (i < RING) return cell(i);
        if (i === SOLVE)
          return {
            card: { label: v.over ? 'Marrow' : 'Solve', art: 'marrow' },
            a11y: { label: 'Solve the mystery', thing: 'marrow' },
          };
        if (i === 8)
          return me === null || v.over
            ? { text: `${v.round + 1}/${ROUNDS}`, a11y: `Round ${v.round + 1} of ${ROUNDS}` }
            : {
                card: { label: nameOf(v.at[me]), mark: 'flag', tone: 'quiet' },
                a11y: `You are at ${nameOf(v.at[me])}. Round ${v.round + 1} of ${ROUNDS}`,
              };
        return i - 2 < v.known.length ? cell(i - 2) : { off: true };
      },
      { look: 'tiles', wide: 0.9 },
    );

    const parts: MiniPart[] = [{ ...grid, a11y: 'Stalls and villagers', directions: false }];

    const lacksBoth = (a: Card, b: Card, p: number) => !((k.can[a] | k.can[b]) & bit(p));
    const moves: MiniTap[] = [];
    if (live) {
      for (const a of reach)
        for (let b = RING; b < v.known.length; b++)
          for (const p of rivals)
            moves.push({
              path: v.again ? [cellOf(b)] : [cellOf(a), cellOf(b)],
              ask: v.again ? 'Who will you ask?' : ['Which villager?', 'Who will you ask?'],
              label: lacksBoth(a, b, p) ? `{${p}} (has neither)` : `Ask {${p}}`,
              move: ['ask', [a, b, p]],
              a11y: { label: `Ask {${p}} about ${pair(a, b)}`, thing: 'ask' },
            });
      for (const [a, b] of left)
        moves.push({
          path: final ? [cellOf(a), cellOf(b)] : [SOLVE, cellOf(a), cellOf(b)],
          ask: final
            ? ['Which villager?', `Guess ${pair(a, b)}?`]
            : ['Guess which stall?', 'Which villager?', `Guess ${pair(a, b)}?`],
          label: 'Guess',
          confirm: true,
          move: ['guess', [a, b]],
          a11y: {
            label: `Guess ${pair(a, b)}`,
            thing: 'guess',
            caution: final ? 'This is your last guess' : 'A wrong guess costs you two turns',
          },
        });
    }

    let prompt: string;
    if (v.over)
      prompt = `The ${nameOf(v.known.lastIndexOf(n))} took it from ${nameOf(v.known.indexOf(n))}.`;
    else if (live && final) prompt = 'Last round. Guess the stall and the villager.';
    else if (live && v.again)
      prompt = `{${last.to}} has neither. Ask once more at ${nameOf(last.stall)}.`;
    else if (live) prompt = mine ? `${told(mine)} Pick a stall.` : 'Pick a stall within two steps.';
    else prompt = last ? told(last) : '';

    const news = mine
      ? [
          {
            move: (mine.to === GUESS
              ? ['guess', [mine.stall, mine.who]]
              : ['ask', [mine.stall, mine.who, mine.to]]) as [string, number[]],
            says:
              mine.to === GUESS
                ? mine.shown
                  ? 'Right. You found the marrow.'
                  : 'Wrong guess.'
                : mine.shown === NONE
                  ? `{${mine.to}} had neither.${v.again && last === mine ? ' Ask once more.' : ''}`
                  : `{${mine.to}} showed ${nameOf(mine.shown)}.`,
          },
        ]
      : [];

    return {
      prompt,
      parts,
      moves,
      news,
      private: true,
      a11y: {
        label: v.over
          ? prompt
          : `Round ${v.round + 1} of ${ROUNDS}.${me !== null ? ` You are at ${nameOf(v.at[me])}.` : ''}${last ? ` ${told(last)}` : ''}`,
        about: v.over
          ? []
          : [
              `Open stalls: ${list(open(k, false))}`,
              `Open villagers: ${list(open(k, true))}`,
              seatOrder(n).some((p) => v.rest[p] > 0) &&
                `Sitting out: ${seatOrder(n)
                  .filter((p) => v.rest[p] > 0)
                  .map((p) => `{${p}} for ${v.rest[p]}`)
                  .join(', ')}`,
              k.never.length > 0 &&
                `Wrong guesses: ${k.never
                  .slice(-3)
                  .map(([a, b]) => pair(a, b))
                  .join(', ')}`,
            ],
      },
    };
  },
});
