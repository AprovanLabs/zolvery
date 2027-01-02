import { video, type Cap } from 'kit';
import { SET, apply, facing, firsts } from 'repo/games/goita/rules';
import { type Ev, type Shot, press } from './shared/cards';
import { look, scene as staged, snug, table, takes } from './shared/staged-cards';

const scene = (deal: (s: any) => any, moves: any[], o: Partial<Shot> & { skip?: number } = {}) => staged(deal, moves, { seek: true, ...o });

const piece = (p: string) => `.z-hand [data-card="${p}"]`;

const cfg = {
  ...table, fit: snug(), open: { w: 420, dpr: 2.5 }, css: '.z-bout-actions,.z-auto{display:none!important}',
  gap: (e: Ev) => (e.end ? 2 : e.mv[0] === 'pass' ? 0.3 : e.seat ? 0.8 : 0.9),
  act: async (c: Cap, e: Ev) => {
    const f = facing(e.a, 0);
    if (!f || firsts(e.a.hands[0], f).length > 1) await press(c, piece(e.mv[1][0]), 0.4);
  },
  tap: (e: Ev) => (e.mv[1][0] === e.mv[1][1] ? `.z-hand [data-card="${e.mv[1][1]}#1"]` : piece(e.mv[1][1])),
};

/** "PL - LS" plays a pawn then a lance, passes, and so on. */
const moves = (s: string): any[] => s.split(' ').map((m) => (m === '-' ? ['pass'] : ['play', [...m]]));

/** Plays `next` after the moves in `past`. `mine` is what I hold then. The others fill their hands, keeping `avoid` for last. */
function hand(scores: number[], dealer: number, past: string, mine: string, next: string, avoid: string, o: Partial<Shot> = {}) {
  const deal = () => {
    const s: any = { target: 150, hand: 4, scores: [...scores], dealer, turn: dealer, phase: 'play', fives: [], dealt: 4, pairs: [], passed: [], ducked: [[], [], [], []], ready: [false, false, false, false], scored: null, hands: [0, 1, 2, 3].map(() => [...SET]) };
    const run = (t: any, list: any[], into: string[][]) => { for (const m of list) { if (m[1]) into[t.turn].push(...m[1]); apply(t, m); } };
    const before: string[][] = [[], [], [], []], after: string[][] = [[...mine], [], [], []];
    run(s, moves(past), before);
    run(structuredClone(s), moves(next), after);
    after[0] = [...mine];
    const left: string[] = [...SET];
    for (const p of [...before, ...after].flat()) { const i = left.indexOf(p); if (i < 0) throw new Error('too many ' + p); left.splice(i, 1); }
    left.sort((a, b) => +avoid.includes(a) - +avoid.includes(b));
    for (let k = 1; k < 4; k++) while (before[k].length + after[k].length < 8) after[k].push(left.shift()!);
    s.hands = after;
    return s;
  };
  return scene(deal, moves(next), o);
}

const shots: Record<string, Shot> = {
  // Match a gold with a gold and answer with a lance.
  a: hand([40, 30], 2, 'PS SG', 'PPLNNSGR', 'GL LN NS - SR', 'RK'),
  // A king matches a bishop, and the rook that follows goes unanswered, so I lead again.
  b: hand([70, 50], 0, 'PN - NG', 'PLSSKR', 'GB KR - - - PS', 'RK', { gap: (e) => (e.mv[0] === 'pass' ? 0.3 : e.seat ? 0.8 : 0.9) }),
  // Nobody answers, and two golds on a free lead score double.
  c: hand([90, 110], 3, 'PL LN - NB - - - PR -', 'RGGS', 'RS - - - GG', 'SK', { fit: snug(50), gap: (e) => (e.end ? 2.2 : e.mv[0] === 'pass' ? 0.35 : 0.8), tail: 0 }),
};

export default video({
  hook: 'Match the last piece, then strike back',
  caption: 'Goita is a partnership game from the Noto Peninsula in Japan, played with 32 pieces. Save a valuable one for last.',
  takes: takes(cfg, shots),
  parts: [
    { take: 'a', cap: 'Answer a gold with a gold of your own' },
    { take: 'b', cap: 'A king can match their bishop' },
    { take: 'c', cap: 'Finish on two golds to score double' },
  ],
  find: { moments: look(cfg, shots) },
});
