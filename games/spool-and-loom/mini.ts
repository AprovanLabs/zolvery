import { defineMini, type MiniFace, type MiniMark, type MiniPart, miniGrid } from 'zolvery';
import {
  type Cloth,
  clothOf,
  describe,
  gain,
  HAND,
  isLoom,
  KIND_NAMES,
  kindOf,
  nextSeat,
  points,
  ROUNDS,
  roundOf,
  threadOf,
  total,
  type View,
  type Weave,
  weave,
} from './rules';

const K = [0, 1, 2];
const MARKS: MiniMark[] = ['ring', 'flower', 'diamond'];
const kind = (k: number) => KIND_NAMES[k].toLowerCase();
const looms = (n: number) => `${n} loom${n === 1 ? '' : 's'}`;
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const sum = (c: Cloth, k: number) =>
  `${kind(k)}: ${c[k]} thread times ${looms(c[k + 3])}, ${pts(points(c, k))}`;
const brief = (c: Cloth) => K.map((k) => `${kind(k)} ${c[k]} by ${c[k + 3]}`).join(', ');

const face = (c: Weave): MiniFace => {
  const k = kindOf(c);
  return isLoom(c)
    ? {
        label: 'Loom',
        sub: KIND_NAMES[k],
        art: 'loom',
        tone: 'accent',
        a11y: { label: `${KIND_NAMES[k]} loom` },
      }
    : {
        label: `${threadOf(c)}`,
        sub: KIND_NAMES[k],
        mark: MARKS[k],
        a11y: { label: `${threadOf(c)} ${kind(k)} thread`, thing: 'spool' },
      };
};

export default defineMini<View>({
  watch: false,
  scored: true,
  accent: 'sea',
  art: {
    loom: [
      {
        d: 'M18 92V10M82 92V10M8 18H92M18 74H82M40 18V74M60 18V74M18 46H82',
        paint: 'detail',
        stroke: 9,
      },
    ],
  },
  things: {
    loom: { about: ['multiplies thread of its kind'], aliases: ['multiplier'] },
    spool: { aliases: ['spool', 'thread'] },
    keep: { icon: 'keep', aliases: ['draft', 'take', 'pick'] },
  },
  view(v, { me, myTurn, result, watching, room }) {
    const small = room === 'watch';
    const n = v.kept.length;
    const done = v.kept[0].length;
    const round = roundOf(done);
    const step = done % HAND;
    const mine = watching ? null : v.mine;
    const cloths = v.kept.map(clothOf);
    const to = nextSeat(me, n, round);
    const recent = !done ? 0 : step === 0 ? 2 : 1;
    const latest = (s: number) => v.kept[s].slice(done - recent);
    const order = Array.from({ length: n }, (_, i) => (me + 1 + i) % n);
    if (result) order.sort((a, b) => total(cloths[b]) - total(cloths[a]));
    const own = cloths[me].slice();
    if (mine && !result) weave(own, mine);

    const board = (rows: number[]): MiniPart => ({
      a11y: "Everyone's thread times looms",
      ...miniGrid(
        rows.length,
        4,
        (_, r, c) => {
          const s = rows[r];
          const gets = !result && !watching && s === to;
          if (c === 0)
            return {
              piece: { seat: s },
              tint: gets ? 'accent' : undefined,
              a11y: {
                label: `{${s}}, ${pts(total(cloths[s]))}`,
                about: [
                  gets && 'gets your cards',
                  !result && recent > 0 && `just kept ${latest(s).map(describe).join(' and ')}`,
                  !result && v.ready[s] && 'ready',
                ],
              },
            };
          const k = c - 1;
          const cl = s === me ? own : cloths[s];
          const fresh =
            !result &&
            (latest(s).some((x) => kindOf(x) === k) || (s === me && !!mine && kindOf(mine) === k));
          return {
            text: `${cl[k]}×${cl[k + 3]}`,
            faint: !cl[k] && !cl[k + 3],
            tint: (result ? points(cl, k) > 0 : fresh) ? s : undefined,
            a11y: { label: `{${s}'s} ${sum(cl, k)}`, value: points(cl, k) },
          };
        },
        { look: 'tiles', wide: 2, clues: { top: ['', ...KIND_NAMES] } },
      ),
    });

    const where = `Round ${round + 1} of ${ROUNDS}, pick ${step + 1} of ${HAND - 1}`;
    if (result)
      return {
        a11y: 'Final thread and looms',
        parts: [board(small ? order.slice(0, 2) : order)],
      };

    const parts: MiniPart[] = [];
    if (small && !watching)
      parts.push({
        a11y: 'Your thread times looms',
        stats: K.map((k) => ({
          mark: MARKS[k],
          value: `${own[k]}×${own[k + 3]}`,
          a11y: `Your ${sum(own, k)}`,
        })),
      });
    else parts.push(board(small ? order.slice(0, 3) : order));

    const keptAt = mine ? v.hand.indexOf(mine) : -1;
    if (!watching && v.hand.length && !(small && !myTurn))
      parts.push({
        a11y: 'Your hand',
        hand: {
          most: HAND,
          cards: v.hand.map((c, i) =>
            keptAt < 0 ? face(c) : { ...face(c), on: i === keptAt, dim: i !== keptAt },
          ),
        },
      });

    const moves = myTurn
      ? v.hand.map((c, i) => {
          const k = kindOf(c);
          const cl = cloths[me];
          const got = gain(cl, c);
          const theirs = gain(cloths[to], c);
          return {
            to: `hand:${i}`,
            move: ['keep', c] as [string, string],
            a11y: {
              label: `Keep ${describe(c)}`,
              thing: 'keep',
              value: got,
              about: [
                got
                  ? `adds ${pts(got)} now`
                  : isLoom(c)
                    ? `each ${kind(k)} thread will score ${cl[k + 3] + 1}`
                    : `needs a ${kind(k)} loom to score`,
                isLoom(c) && got > 0 && `each ${kind(k)} thread will score ${cl[k + 3] + 1}`,
                theirs > 0 && `would add ${pts(theirs)} for {${to}}`,
              ],
            },
          };
        })
      : [];

    let prompt = '';
    if (myTurn) {
      if (!done) prompt = small ? 'Keep a card' : 'Keep a card. Thread × looms = points';
      else if (step === 0) prompt = small ? 'Round 2' : `Round 2. Now pass to {${to}}`;
      else prompt = small ? 'Keep a card' : `Keep one, pass the rest to {${to}}`;
    } else if (mine) prompt = `You kept ${describe(mine)}`;

    return {
      private: mine ? true : undefined,
      prompt,
      a11y: {
        label: where,
        about: [
          !watching && `you have ${brief(cloths[me])}`,
          !watching && `your cards pass to {${to}}, who has ${brief(cloths[to])}`,
          !watching &&
            done > 0 &&
            step === 0 &&
            `you got the last card, ${describe(v.kept[me][done - 1])}`,
        ],
      },
      parts,
      moves,
    };
  },
});
