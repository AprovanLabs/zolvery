import {
  cardEffects,
  clash,
  type EffectSource,
  isLane,
  type LaneAim,
  laneTargets,
  openLanes,
  type Random,
  type Result,
  refuse,
  type Seat,
} from 'zolvery';
import { type Act, aimOf, CARDS, DECKS, type Guild, type Trait, type When } from './cards';

export const LANES = 3;
export const GATE = 12;
export const ROUNDS = 10;
export const HAND = 4;
export const MOST_HELD = 5;
export const INCOME = 3;
/** From this round on, each turn brings one more favor. */
export const LATE = 4;
export const MOST_FAVORS = 8;
export const MOST_GRIT = 9;
/** Favors the second player starts with. */
export const HEAD_START = 2;

export const income = (round: number) => (round >= LATE ? INCOME + 1 : INCOME);

export interface Ally {
  id: string;
  grit: number;
  /** Arrived this turn and waits for the next. */
  fresh?: boolean;
  /** Dozes through its next advance. */
  lull?: boolean;
}

export interface Side {
  guild: Guild | null;
  gate: number;
  favors: number;
  lanes: (Ally | null)[];
  hand: string[];
  deck: string[];
  used: string[];
  /** Cards drawn that the one looking ahead can't know. Only in a bot's plans. */
  unseen?: number;
}

/** What one bridge saw in an advance. */
export interface Push {
  /** Grit taken off the rival's gate. */
  hit: number;
  /** Whether the two allies clashed. */
  clash: boolean;
}

export interface News {
  by: Seat;
  /** Counts moves, so views can tell one from the next. */
  n: number;
  /** The card played, or null for an advance. */
  card: string | null;
  lane: number;
  /** One entry per bridge of an advance. */
  push?: Push[];
}

export interface State {
  sides: Side[];
  /** Who moves first. */
  first: Seat;
  /** Turns finished. */
  turns: number;
  /** Whether each seat has chosen a deck. */
  chosen: boolean[];
  last: News | null;
}

export interface SeenSide {
  guild: Guild | null;
  gate: number;
  favors: number;
  lanes: (Ally | null)[];
  held: number;
  left: number;
}

export interface View {
  sides: SeenSide[];
  hand: string[];
  first: Seat;
  turns: number;
  chosen: boolean[];
  last: News | null;
}

export interface Play {
  card: string;
  /** The bridge. Leave out for a trick that needs none. */
  lane?: number;
}

const side = (): Side => ({
  guild: null,
  gate: GATE,
  favors: 0,
  lanes: [null, null, null],
  hand: [],
  deck: [],
  used: [],
});

export const start = (random: Random): State => ({
  sides: [side(), side()],
  first: random.int(0, 1),
  turns: 0,
  chosen: [false, false],
  last: null,
});

type Clock = { first: Seat; turns: number; chosen: boolean[] };
export const choosing = (s: Clock) => !s.chosen[0] || !s.chosen[1];
export const turnOf = (s: Clock): Seat => (s.first + s.turns) % 2;
export const roundOf = (s: Clock) => Math.min(ROUNDS, Math.floor(s.turns / 2) + 1);
export const over = (s: { turns: number; sides: { gate: number }[] }) =>
  s.turns >= ROUNDS * 2 || s.sides[0].gate <= 0 || s.sides[1].gate <= 0;
export function waiting(s: State): Seat[] {
  if (choosing(s)) return [0, 1].filter((i) => !s.chosen[i]);
  return over(s) ? [] : [turnOf(s)];
}

// Effects

const many = (n: number, one: string) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);
const WHO: Record<LaneAim, string> = {
  here: 'your ally',
  across: 'the rival across',
  beside: 'each neighbor',
  others: 'each other ally',
  mine: 'all your allies',
  theirs: 'all rivals',
  all: 'everyone',
};
const who = (to?: LaneAim) => WHO[to ?? 'here'];

interface From extends EffectSource {
  random?: Random;
}

const spots = (s: State, f: From, to?: LaneAim) =>
  laneTargets([s.sides[0].lanes, s.sides[1].lanes], f.seat, f.at, to ?? 'here');
const each = (s: State, f: From, to: LaneAim | undefined, fn: (a: Ally) => void) => {
  for (const p of spots(s, f, to)) fn(s.sides[p.seat].lanes[p.lane]!);
};
const any = (s: State, _: number, f: From, to?: LaneAim) => spots(s, f, to).length > 0;
const addFavors = (p: Side, n: number) => {
  p.favors = Math.min(MOST_FAVORS, p.favors + n);
};

export function drawCards(p: Side, n: number, random?: Random) {
  for (let i = 0; i < n && p.hand.length + (p.unseen ?? 0) < MOST_HELD; i++) {
    if (p.unseen !== undefined) {
      p.unseen++;
      continue;
    }
    if (!p.deck.length) {
      if (!p.used.length || !random) return;
      p.deck = random.shuffle(p.used);
      p.used = [];
    }
    p.hand.push(p.deck.pop()!);
  }
}

const EFFECTS = cardEffects<State, When, Act, LaneAim, From>({
  when: { play: '', arrive: 'On arrival', turn: 'Each turn', gone: 'On retreat' },
  actions: {
    hurt: {
      run: (s, n, f, to) =>
        each(s, f, to, (a) => {
          a.grit -= n;
        }),
      useful: any,
      say: (n, to) => `take ${n} grit from ${who(to)}`,
      tag: (n) => `Hit ${n}`,
    },
    boost: {
      run: (s, n, f, to) =>
        each(s, f, to, (a) => {
          a.grit = Math.min(MOST_GRIT, a.grit + n);
        }),
      useful: any,
      say: (n, to) => `give ${n} grit to ${who(to)}`,
      tag: (n) => `+${n} grit`,
    },
    lull: {
      run: (s, _, f, to) =>
        each(s, f, to, (a) => {
          a.lull = true;
        }),
      useful: (s, _, f, to) => spots(s, f, to).some((p) => !s.sides[p.seat].lanes[p.lane]!.lull),
      say: (_, to) => `make ${who(to)} doze for a turn`,
      tag: () => 'Doze',
    },
    draw: {
      run: (s, n, f) => drawCards(s.sides[f.seat], n, f.random),
      say: (n) => `draw ${many(n, 'card')}`,
      tag: (n) => `Draw ${n}`,
    },
    gain: {
      run: (s, n, f) => addFavors(s.sides[f.seat], n),
      say: (n) => `gain ${many(n, 'favor')}`,
      tag: (n) => `+${n} favor`,
    },
    mend: {
      run: (s, n, f) => {
        const p = s.sides[f.seat];
        p.gate = Math.min(GATE, p.gate + n);
      },
      useful: (s, _, f) => s.sides[f.seat].gate < GATE,
      say: (n) => `mend your gate by ${n}`,
      tag: (n) => `Mend ${n}`,
    },
    strike: {
      run: (s, n, f) => {
        const p = s.sides[1 - f.seat];
        p.gate = Math.max(0, p.gate - n);
      },
      say: (n) => `hit the rival gate for ${n}`,
      tag: (n) => `Gate −${n}`,
    },
  },
});

export const TRAITS: Record<Trait, { tag: string; text: string }> = {
  plated: { tag: 'Plated', text: 'Plated: loses 1 less grit in clashes.' },
  glide: { tag: 'Glide', text: 'Glide: flies past rivals to the gate.' },
};

const grows = (id: string) =>
  CARDS[id].fx?.some((e) => e.when === 'turn' && e.do === 'boost' && e.to === 'here') ?? false;

/** What a card does, in a sentence or two. */
export function textOf(id: string): string {
  const c = CARDS[id];
  const parts: string[] = [];
  if (c.trait) parts.push(TRAITS[c.trait].text);
  if (grows(id))
    parts.push(
      'Grows: gains 1 grit each turn.',
      EFFECTS.say(c.fx!.filter((e) => e.when !== 'turn')),
    );
  else if (c.fx) {
    const t = EFFECTS.say(c.fx);
    const said =
      c.grit === undefined
        ? t
            .replace('the rival across', 'a rival')
            .replace('the rival across', 'it')
            .replace('your ally', 'an ally')
        : EFFECTS.say(c.fx).replace('your ally', 'it');
    parts.push(said);
  }
  return parts.filter(Boolean).join(' ') || 'A sturdy ally.';
}

/** A word or two for the card's face. */
export function tagOf(id: string): string {
  const c = CARDS[id];
  if (c.trait) return TRAITS[c.trait].tag;
  if (grows(id)) return 'Grows';
  return EFFECTS.tag(c.fx);
}

// Moves

/** Sends home every ally out of grit, then runs what they do on leaving. */
function sweep(s: State, random?: Random) {
  for (let again = true; again; ) {
    again = false;
    const gone: { a: Ally; seat: Seat; at: number }[] = [];
    for (let seat = 0; seat < 2; seat++) {
      const p = s.sides[seat];
      for (let at = 0; at < LANES; at++) {
        const a = p.lanes[at];
        if (a && a.grit <= 0) {
          p.lanes[at] = null;
          p.used.push(a.id);
          gone.push({ a, seat, at });
        }
      }
    }
    for (const g of gone) {
      EFFECTS.run(s, CARDS[g.a.id].fx, 'gone', { seat: g.seat, at: g.at, random });
      again = true;
    }
  }
}

/** The bridges `card` may be played on, [-1] for a trick that needs none, or [] when it can't be played. */
export function targets(s: State, seat: Seat, card: string): number[] {
  const c = CARDS[card];
  const p = s.sides[seat];
  if (c.cost > p.favors) return [];
  if (c.grit !== undefined) return openLanes(p.lanes);
  const aim = aimOf(card);
  if (!aim) return EFFECTS.useful(s, c.fx, 'play', { seat, at: -1 }) ? [-1] : [];
  const out: number[] = [];
  for (let at = 0; at < LANES; at++)
    if (EFFECTS.useful(s, c.fx!.slice(0, 1), 'play', { seat, at })) out.push(at);
  return out;
}

/** Why `card` can't be played now. */
export function whyNot(s: State, seat: Seat, card: string): string {
  const c = CARDS[card];
  const short = c.cost - s.sides[seat].favors;
  if (short > 0) return `Needs ${short} more ${short === 1 ? 'favor' : 'favors'}`;
  if (c.grit !== undefined) return 'No free bridge';
  return aimOf(card) === 'across' || c.fx?.[0].to === 'theirs'
    ? 'No rival to hit'
    : 'Needs an ally';
}

/** Plays a card already known to be legal. */
export function apply(s: State, seat: Seat, card: string, lane: number, random?: Random) {
  const c = CARDS[card];
  const p = s.sides[seat];
  p.favors -= c.cost;
  p.hand.splice(p.hand.indexOf(card), 1);
  const from = { seat, at: lane, random };
  if (c.grit !== undefined) {
    p.lanes[lane] = { id: card, grit: c.grit, fresh: true };
    EFFECTS.run(s, c.fx, 'arrive', from);
  } else {
    EFFECTS.run(s, c.fx, 'play', from);
    p.used.push(card);
  }
  sweep(s, random);
}

const guard = (a: Ally) => (CARDS[a.id].trait === 'plated' ? 1 : 0);

/** What each of `seat`'s allies would do on advancing now. */
export function pushes(mine: readonly (Ally | null)[], theirs: readonly (Ally | null)[]): Push[] {
  return mine.map((a, i) => {
    if (!a || a.lull || a.fresh) return { hit: 0, clash: false };
    if (theirs[i] && CARDS[a.id].trait !== 'glide') return { hit: 0, clash: true };
    return { hit: a.grit, clash: false };
  });
}

/** Advances `seat`'s allies and passes the turn. */
export function advance(s: State, seat: Seat, random?: Random): Push[] {
  const mine = s.sides[seat].lanes;
  const rival = s.sides[1 - seat];
  const out = pushes(mine, rival.lanes);
  for (let i = 0; i < LANES; i++) {
    const a = mine[i];
    if (!a) continue;
    if (a.lull || a.fresh) {
      delete a.lull;
      delete a.fresh;
      continue;
    }
    const b = rival.lanes[i];
    if (out[i].clash && b) {
      const [x, y] = clash(a.grit, b.grit, guard(a), guard(b));
      a.grit = x;
      b.grit = y;
    } else rival.gate = Math.max(0, rival.gate - out[i].hit);
  }
  sweep(s, random);
  s.turns++;
  if (!over(s)) begin(s, turnOf(s), random);
  return out;
}

function begin(s: State, seat: Seat, random?: Random) {
  const p = s.sides[seat];
  addFavors(p, income(roundOf(s)));
  if (s.turns >= 2) drawCards(p, 1, random);
  for (let at = 0; at < LANES; at++) {
    const a = p.lanes[at];
    if (a) EFFECTS.run(s, CARDS[a.id].fx, 'turn', { seat, at, random });
  }
  sweep(s, random);
  p.hand = DECKS.sort(p.hand);
}

export function choose(s: State, seat: Seat, deck: unknown, random: Random) {
  if (s.chosen[seat]) refuse('You have already chosen a deck');
  const cards = DECKS.read(deck);
  const p = s.sides[seat];
  p.guild = (DECKS.groups(cards)[0] as Guild | undefined) ?? null;
  p.deck = random.shuffle(cards);
  s.chosen[seat] = true;
  if (choosing(s)) return;
  for (const q of s.sides) {
    drawCards(q, HAND, random);
    q.hand = DECKS.sort(q.hand);
  }
  s.sides[1 - s.first].favors = HEAD_START;
  begin(s, s.first, random);
}

const count = (s: State) => (s.last?.n ?? 0) + 1;

export function play(s: State, seat: Seat, args: Play, random: Random) {
  if (choosing(s)) refuse('Choose a deck first');
  const card = args && typeof args === 'object' ? args.card : null;
  if (typeof card !== 'string' || !s.sides[seat].hand.includes(card))
    refuse('Choose a card from your hand');
  const open = targets(s, seat, card);
  if (!open.length) refuse(whyNot(s, seat, card));
  let lane = -1;
  if (open[0] !== -1) {
    if (!isLane(args.lane, LANES) || !open.includes(args.lane))
      refuse('Choose another bridge for that card');
    lane = args.lane;
  }
  apply(s, seat, card, lane, random);
  const p = s.sides[seat];
  p.hand = DECKS.sort(p.hand);
  s.last = { by: seat, n: count(s), card, lane };
}

const copyLanes = (l: readonly (Ally | null)[]) => l.map((a) => (a ? { ...a } : null));

export function endTurn(s: State, seat: Seat, random: Random) {
  if (choosing(s)) refuse('Choose a deck first');
  const push = advance(s, seat, random);
  s.last = { by: seat, n: count(s), card: null, lane: -1, push };
}

export const fielded = (lanes: readonly (Ally | null)[]) =>
  lanes.reduce((n, a) => n + (a ? a.grit : 0), 0);

export function outcome(s: State): Result | null {
  if (choosing(s) || !over(s)) return null;
  const [a, b] = s.sides;
  if (a.gate <= 0 && b.gate <= 0) return { winners: [0, 1], label: 'Both gates fell' };
  if (a.gate <= 0 || b.gate <= 0) {
    const w = a.gate <= 0 ? 1 : 0;
    return { winners: [w], label: `Gate broken with ${s.sides[w].gate} to spare` };
  }
  if (a.gate !== b.gate)
    return {
      winners: [a.gate > b.gate ? 0 : 1],
      label: `Sturdier gate after ${ROUNDS} rounds`,
    };
  const x = fielded(a.lanes);
  const y = fielded(b.lanes);
  if (x !== y) return { winners: [x > y ? 0 : 1], label: 'Gates level, won with more grit' };
  return { winners: [0, 1], label: 'Both gates held' };
}

export const see = (s: State, seat: Seat | null): View => ({
  sides: s.sides.map((p) => ({
    guild: choosing(s) ? null : p.guild,
    gate: p.gate,
    favors: p.favors,
    lanes: p.lanes,
    held: p.hand.length,
    left: choosing(s) ? 0 : p.deck.length,
  })),
  hand: seat === null ? [] : s.sides[seat].hand,
  first: s.first,
  turns: s.turns,
  chosen: s.chosen,
  last: s.last,
});

/** A copy to try moves on. */
export const copy = (s: State): State => ({
  sides: s.sides.map((p) => ({
    ...p,
    lanes: copyLanes(p.lanes),
    hand: p.hand.slice(),
    used: p.used.slice(),
  })),
  first: s.first,
  turns: s.turns,
  chosen: s.chosen,
  last: null,
});

/** The position as `seat` knows it. Cards still to come stay unknown. */
export const known = (v: View, seat: Seat): State => ({
  sides: v.sides.map((p, i) => ({
    guild: p.guild,
    gate: p.gate,
    favors: p.favors,
    lanes: copyLanes(p.lanes),
    hand: i === seat ? v.hand.slice() : [],
    deck: [],
    used: [],
    unseen: i === seat ? 0 : p.held,
  })),
  first: v.first,
  turns: v.turns,
  chosen: v.chosen,
  last: null,
});
