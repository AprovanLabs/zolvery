// The rules of Kite Bluff, shared by the engine, the bots, and the view.
import { deal, forTable, isSeat, type Random, refuse, seatOrder, without } from 'zolvery';

export type Kite = 'crane' | 'octopus' | 'hawk' | 'turtle';
export const KITES: readonly Kite[] = ['crane', 'octopus', 'hawk', 'turtle'];
export const NAMES: Record<Kite, string> = {
  crane: 'Crane',
  octopus: 'Octopus',
  hawk: 'Hawk',
  turtle: 'Turtle',
};

export type Act = 'climb' | 'cut' | Kite;
export const ACTS: readonly Act[] = ['climb', 'cut', ...KITES];
export type Answer = 'allow' | 'challenge' | 'block';

/** The top of the sky. A flyer who starts a turn here must cut. */
export const TOP = 6;
/** The least height to cut from. */
export const CUT_AT = 4;
export const START = 1;
export const SOAR = 3;
export const SNATCH = 2;
export const DIVE = 1;
/** The most height the gust holds. */
export const GUST = 3;
/** Dusk ends the game after this many rounds. */
export const ROUNDS = 10;

/** Copies of each kite in the deck. */
export const copiesFor = (seats: number) => forTable({ 3: 3, 5: 4 }, seats);

/** The kite that blocks each claim. */
export const BLOCKS: Partial<Record<Kite, Kite>> = { octopus: 'octopus', hawk: 'turtle' };

export const isKite = (a: Act): a is Kite => a !== 'climb' && a !== 'cut';
export const aimed = (a: Act) => a !== 'climb' && a !== 'crane';
export const strikes = (a: Act) => a === 'cut' || a === 'hawk';

export interface Play {
  by: number;
  act: Act;
  target: number | null;
}

export interface Loss {
  seat: number;
  kite: Kite;
}

/** One turn, as the table saw it. */
export interface Turn extends Play {
  round: number;
  /** Who answers the claim. Null for a move anyone may make. */
  judge: number | null;
  /** The kite the judge claims to block with. */
  block: Kite | null;
  /** Who challenged. */
  caller: number | null;
  /** Whether the challenged claim was true. */
  proved: boolean;
  /** Whether the move went through. */
  done: boolean;
  /** Whether the claim, and the block, were lies. Null where unknown. */
  lie: boolean | null;
  blockLie: boolean | null;
  losses: Loss[];
  /** Height the winner of a challenge took from the gust. */
  won: number;
  /** Heights and the gust once the turn is over. */
  heights: number[];
  gust: number;
}

export type Phase = 'act' | 'answer' | 'block' | 'lose';

interface Flyer {
  hand: Kite[];
  lost: Kite[];
  height: number;
}

export interface State {
  flyers: Flyer[];
  deck: Kite[];
  gust: number;
  round: number;
  first: number;
  turn: number;
  lookout: number;
  phase: Phase;
  /** The turn under way. */
  now: Turn | null;
  /** Who must choose a kite to lose, and whether the claim lands afterward. */
  losing: { seat: number; then: boolean } | null;
  /** seen[viewer][seat] holds the kites the viewer peeked at and that are still there. */
  seen: Kite[][][];
  log: Turn[];
  winners: number[] | null;
  salt: number;
}

export interface SeenFlyer {
  kites: number;
  hand: Kite[] | null;
  /** Kites of theirs this viewer peeked at. */
  seen: Kite[];
  lost: Kite[];
  height: number;
}

export interface View {
  flyers: SeenFlyer[];
  gust: number;
  round: number;
  turn: number;
  lookout: number;
  phase: Phase;
  now: Turn | null;
  losing: number | null;
  log: Turn[];
  winners: number[] | null;
  salt: number;
}

interface Sky {
  flyers: readonly { height: number; kites?: number; hand: Kite[] | null }[];
}
const count = (f: Sky['flyers'][number]) => f.kites ?? f.hand?.length ?? 0;
export const aloft = (s: Sky) => s.flyers.flatMap((f, i) => (count(f) > 0 ? [i] : []));

function nextAloft(s: Sky, from: number) {
  for (const i of seatOrder(s.flyers.length, from + 1)) if (count(s.flyers[i]) > 0) return i;
  return from;
}

/** Who answers a claim by `by`: its target, or the lookout for a Crane. */
export function judgeFor(s: Sky & { lookout: number }, by: number, target: number | null) {
  if (target !== null) return target;
  return s.lookout !== by && count(s.flyers[s.lookout]) > 0 ? s.lookout : nextAloft(s, s.lookout);
}

export const forced = (s: Sky, me: number) => s.flyers[me].height >= TOP;

/** Why `me` can't aim `act` at `t`, or null when they can. */
export function problem(s: Sky, me: number, act: Act, t: number): string | null {
  if (t === me || !s.flyers[t]) return 'Choose a rival';
  if (!count(s.flyers[t])) return 'That flyer is out';
  const h = s.flyers[me].height;
  const o = s.flyers[t].height;
  if (act === 'cut') {
    if (h < CUT_AT) return `Climb to height ${CUT_AT} to cut`;
    if (h < TOP && o >= h) return 'You can only cut a rival below you';
  }
  if (act === 'octopus' && o === 0) return 'That rival has no height to take';
  if (act === 'hawk' && h < DIVE) return `The Hawk needs height ${DIVE}`;
  return null;
}

export function legal(s: Sky, me: number): Play[] {
  const out: Play[] = [];
  const must = forced(s, me);
  const others = aloft(s).filter((i) => i !== me);
  for (const act of ACTS) {
    if (must && act !== 'cut') continue;
    if (!aimed(act)) out.push({ by: me, act, target: null });
    else for (const t of others) if (!problem(s, me, act, t)) out.push({ by: me, act, target: t });
  }
  return out;
}

export const clamp = (h: number) => Math.max(0, Math.min(TOP, h));

/** Everyone's height after a move goes through. */
export function after(heights: readonly number[], p: Play): number[] {
  const h = heights.slice();
  const a = p.by;
  const t = p.target ?? a;
  if (p.act === 'climb' || p.act === 'turtle') h[a] += 1;
  else if (p.act === 'cut') h[a] = 0;
  else if (p.act === 'crane') h[a] += SOAR;
  else if (p.act === 'octopus') {
    const k = Math.min(SNATCH, h[t]);
    h[t] -= k;
    h[a] += k;
  } else h[a] -= DIVE;
  return h.map(clamp);
}

export function setup(seats: number, random: Random): State {
  const all: Kite[] = [];
  for (const k of KITES) for (let i = 0; i < copiesFor(seats); i++) all.push(k);
  const { hands, rest } = deal(random.shuffle(all), seats, 2);
  const first = random.int(0, seats - 1);
  return {
    flyers: hands.map((hand) => ({ hand, lost: [], height: START })),
    deck: rest,
    gust: 0,
    round: 1,
    first,
    turn: first,
    lookout: (first + seats - 1) % seats,
    phase: 'act',
    now: null,
    losing: null,
    seen: hands.map(() => hands.map(() => [])),
    log: [],
    winners: null,
    salt: random.int(0, 1e9),
  };
}

export function turn(s: State): number {
  if (s.phase === 'answer') return s.now!.judge!;
  if (s.phase === 'lose') return s.losing!.seat;
  return s.turn;
}

export function act(s: State, args: unknown, random: Random) {
  if (s.phase !== 'act') refuse('It is not time to move');
  const given = (args && typeof args === 'object' ? args : {}) as {
    act?: unknown;
    target?: unknown;
  };
  const what = given.act as Act;
  if (!ACTS.includes(what)) refuse('Choose a move');
  const me = s.turn;
  if (forced(s, me) && what !== 'cut') refuse('At the top of the sky you must cut a string');
  let target: number | null = null;
  if (aimed(what)) {
    if (!isSeat(given.target, s.flyers.length)) refuse('Choose a rival');
    target = given.target;
    const why = problem(s, me, what, target);
    if (why) refuse(why);
  }
  const rec: Turn = {
    by: me,
    act: what,
    target,
    round: s.round,
    judge: null,
    block: null,
    caller: null,
    proved: false,
    done: false,
    lie: null,
    blockLie: null,
    losses: [],
    won: 0,
    heights: [],
    gust: 0,
  };
  s.now = rec;
  if (!isKite(what)) return land(s, random);
  rec.judge = judgeFor(s, me, target);
  if (target === null) s.lookout = nextAloft(s, rec.judge);
  rec.lie = !s.flyers[me].hand.includes(what);
  s.phase = 'answer';
}

export function answer(s: State, a: Answer, random: Random) {
  if (s.phase !== 'answer' && s.phase !== 'block') refuse('There is no claim to answer');
  if (a !== 'allow' && a !== 'challenge' && a !== 'block') refuse('Allow, challenge, or block');
  const rec = s.now!;
  const kite = rec.act as Kite;
  const judge = rec.judge!;
  if (s.phase === 'answer') {
    if (a === 'allow') return land(s, random);
    if (a === 'block') {
      const b = BLOCKS[kite] ?? refuse(`No kite blocks the ${NAMES[kite]}`);
      rec.block = b;
      rec.blockLie = !s.flyers[judge].hand.includes(b);
      s.phase = 'block';
      return;
    }
    return duel(s, judge, rec.by, kite, !rec.lie, random);
  }
  if (a === 'block') refuse('Allow the block or challenge it');
  if (a === 'allow') return stopped(s);
  duel(s, rec.by, judge, rec.block!, !rec.blockLie, random);
}

function duel(s: State, caller: number, holder: number, kite: Kite, real: boolean, r: Random) {
  const rec = s.now!;
  rec.caller = caller;
  rec.proved = real;
  const winner = s.flyers[real ? holder : caller];
  const loser = real ? caller : holder;
  rec.won = clamp(winner.height + s.gust) - winner.height;
  winner.height += rec.won;
  s.gust = 0;
  if (real) {
    // The proven kite goes back and a fresh one replaces it.
    const f = s.flyers[holder];
    s.deck = r.shuffle([...s.deck, kite]);
    f.hand = [...without(f.hand, kite), s.deck.shift()!];
    forget(s, holder, kite);
  }
  if (rec.block && real) pay(s);
  strike(s, loser, loser !== rec.by, r);
}

function forget(s: State, seat: number, kite: Kite) {
  for (const row of s.seen) row[seat] = without(row[seat], kite);
}

/** A Hawk that wasn't caught lying costs its height even when it comes to nothing. */
function pay(s: State) {
  const rec = s.now!;
  if (rec.act === 'hawk') s.flyers[rec.by].height = clamp(s.flyers[rec.by].height - DIVE);
}

function stopped(s: State) {
  pay(s);
  finish(s);
}

function strike(s: State, seat: number, then: boolean, random: Random) {
  const hand = s.flyers[seat].hand;
  if (hand.length > 1 && hand[0] !== hand[1]) {
    s.losing = { seat, then };
    s.phase = 'lose';
    return;
  }
  drop(s, seat, hand[0]);
  onward(s, then, random);
}

export function lose(s: State, kite: Kite, random: Random) {
  if (s.phase !== 'lose') refuse('You have no kite to give up');
  const { seat, then } = s.losing!;
  if (!s.flyers[seat].hand.includes(kite)) refuse('Choose one of your kites');
  s.losing = null;
  drop(s, seat, kite);
  onward(s, then, random);
}

function drop(s: State, seat: number, kite: Kite) {
  const f = s.flyers[seat];
  f.hand = without(f.hand, kite);
  f.lost.push(kite);
  s.now!.losses.push({ seat, kite });
  forget(s, seat, kite);
  if (!f.hand.length) f.height = 0;
}

function onward(s: State, then: boolean, random: Random) {
  if (then) land(s, random);
  else finish(s);
}

function land(s: State, random: Random) {
  const rec = s.now!;
  const t = rec.target;
  if (t !== null && !s.flyers[t].hand.length) {
    pay(s);
    return finish(s);
  }
  rec.done = true;
  const h = after(
    s.flyers.map((f) => f.height),
    rec,
  );
  s.flyers.forEach((f, i) => {
    f.height = h[i];
  });
  if (strikes(rec.act)) return strike(s, t!, false, random);
  if (rec.act === 'turtle') {
    const known = s.seen[rec.by][t!];
    let hidden = s.flyers[t!].hand.slice();
    for (const k of known) hidden = without(hidden, k);
    if (hidden.length) known.push(random.pick(hidden));
  }
  finish(s);
}

function finish(s: State) {
  const rec = s.now!;
  if (rec.judge !== null && rec.caller === null) s.gust = Math.min(GUST, s.gust + 1);
  rec.heights = s.flyers.map((f) => f.height);
  rec.gust = s.gust;
  s.log.push(rec);
  s.now = null;
  s.losing = null;
  s.phase = 'act';
  const left = aloft(s);
  if (left.length === 1) {
    s.winners = left;
    return;
  }
  const n = s.flyers.length;
  const next = nextAloft(s, s.turn);
  const lap = (i: number) => (i - s.first + n) % n;
  if (lap(next) <= lap(s.turn)) {
    if (s.round >= ROUNDS) {
      const score = (i: number) => s.flyers[i].hand.length * 100 + s.flyers[i].height;
      const best = Math.max(...left.map(score));
      s.winners = left.filter((i) => score(i) === best);
      return;
    }
    s.round++;
  }
  s.turn = next;
  if (!s.flyers[s.lookout].hand.length) s.lookout = nextAloft(s, s.lookout);
}

export function view(s: State, me: number | null): View {
  const over = !!s.winners;
  const mask = (r: Turn): Turn =>
    over
      ? r
      : {
          ...r,
          lie: r.by === me || (r.caller !== null && !r.block) ? r.lie : null,
          blockLie: r.judge === me || (r.caller !== null && r.block) ? r.blockLie : null,
        };
  return {
    flyers: s.flyers.map((f, i) => ({
      kites: f.hand.length,
      hand: over || i === me ? f.hand : null,
      seen: me === null || i === me || over ? [] : s.seen[me][i],
      lost: f.lost,
      height: f.height,
    })),
    gust: s.gust,
    round: s.round,
    turn: s.turn,
    lookout: s.lookout,
    phase: s.phase,
    now: s.now && mask(s.now),
    losing: s.losing ? s.losing.seat : null,
    log: s.log.map(mask),
    winners: s.winners,
    salt: s.salt,
  };
}
