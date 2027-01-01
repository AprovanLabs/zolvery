// The rules of Before the Orchard: what each event does to a valley, and how
// puzzles and the player's arrangements are written.
import {
  dayNumber,
  grid,
  onlySolution,
  type PuzzleBank,
  type Strength,
  sharedSteps,
  solutions,
} from 'zolvery';

export const SIZE = 7;
export const g = grid(SIZE);

export const GRASS = 0;
export const WOODS = 1;
export const STUMPS = 2;
export const ORCHARD = 3;
export const ROAD = 4;
export const RIVER = 5;
export const DROWNED = 6;
export const BRIDGE = 7;

export const LAND = [
  'grass',
  'woods',
  'stumps',
  'orchard',
  'road',
  'river',
  'drowned trees',
  'bridge',
];

export const KINDS = ['woods', 'orchard', 'cutters', 'road', 'river'] as const;
export type Kind = (typeof KINDS)[number];

// What each event leaves on grass, woods, stumps, orchard, road, river,
// drowned trees, and bridge.
export const AFTER: Record<Kind, readonly number[]> = {
  woods: [WOODS, WOODS, WOODS, ORCHARD, WOODS, RIVER, DROWNED, BRIDGE],
  orchard: [ORCHARD, ORCHARD, ORCHARD, ORCHARD, ROAD, RIVER, DROWNED, BRIDGE],
  cutters: [GRASS, STUMPS, STUMPS, GRASS, ROAD, RIVER, DROWNED, BRIDGE],
  road: [ROAD, ROAD, ROAD, ROAD, ROAD, BRIDGE, BRIDGE, BRIDGE],
  river: [RIVER, DROWNED, RIVER, DROWNED, RIVER, RIVER, DROWNED, BRIDGE],
};

export interface Happening {
  kind: Kind;
  /** The squares it covers. Roads and rivers list theirs from one end to the other. */
  cells: number[];
}

export interface Valley {
  /** In the order the player is first shown. */
  events: Happening[];
  /** The valley today. */
  today: number[];
}

export function happen(land: readonly number[], e: Happening): number[] {
  const out = land.slice();
  const after = AFTER[e.kind];
  for (const i of e.cells) out[i] = after[out[i]];
  return out;
}

export const meadow = () => g.fill(GRASS);

/** The valley after the events in `order`. */
export function history(events: readonly Happening[], order: readonly number[]): number[] {
  let land = meadow();
  for (const k of order) land = happen(land, events[k]);
  return land;
}

/** Squares where two valleys differ. */
export const differ = (a: readonly number[], b: readonly number[]) =>
  g.cells.filter((i) => a[i] !== b[i]);

/** Up to `limit` orders that lead to today's valley. */
export function solveValley({ events, today }: Valley, limit = 2) {
  const n = events.length;
  const order: number[] = [];
  const lands = [meadow()];
  const used = events.map(() => false);
  // Squares no remaining event can touch must already match.
  const cover = g.fill(0);
  events.forEach((e, k) => {
    for (const i of e.cells) cover[i] |= 1 << k;
  });
  let left = (1 << n) - 1;
  return solutions<number[], number>(
    {
      choices() {
        const land = lands[lands.length - 1];
        for (let i = 0; i < g.size; i++) if (!(cover[i] & left) && land[i] !== today[i]) return [];
        if (!left) return null;
        const out: number[] = [];
        for (let k = 0; k < n; k++) if (!used[k]) out.push(k);
        return out;
      },
      play(k) {
        used[k] = true;
        left &= ~(1 << k);
        order.push(k);
        lands.push(happen(lands[lands.length - 1], events[k]));
      },
      undo(k) {
        used[k] = false;
        left |= 1 << k;
        order.pop();
        lands.pop();
      },
      answer: () => order.slice(),
    },
    limit,
  );
}

// Written puzzles: "woods:a1a2b2 road:a4b4c4 ... = 3142". Events come in the
// order first shown, and the digits give the true order, counting from 1.

const FORM = 'Write events such as "woods:a1a2b2 road:a4b4c4", then "=" and their order, as 21';

export function write(events: readonly Happening[], order: readonly number[]): string {
  const list = events.map((e) => `${e.kind}:${e.cells.map(g.name).join('')}`);
  return `${list.join(' ')} = ${order.map((k) => k + 1).join('')}`;
}

export function parse(text: string): { valley: Valley; answer: number[] } {
  const [list, digits, extra] = text.split('=').map((s) => s.trim());
  if (!list || !digits || extra !== undefined) throw new Error(FORM);
  const events = list.split(/\s+/).map((part): Happening => {
    const m = /^([a-z]+):((?:[a-g][1-7])+)$/.exec(part);
    if (!m || !KINDS.includes(m[1] as Kind)) throw new Error(FORM);
    const cells = m[2].match(/../g)!.map(g.parse);
    if (new Set(cells).size !== cells.length) throw new Error('An event names a square twice');
    return { kind: m[1] as Kind, cells };
  });
  if (events.length < 3 || events.length > 5) throw new Error('A valley has 3 to 5 events');
  if (new Set(events.map((e) => e.kind)).size !== events.length)
    throw new Error('Each kind of event happens once');
  const answer = [...digits].map((d) => Number(d) - 1);
  if (!isOrder(answer, events.length)) throw new Error(FORM);
  return { valley: { events, today: history(events, answer) }, answer };
}

export const read = (text: string) => parse(text).valley;

export const solve = (v: Valley): Step[] | null => {
  const order = onlySolution(solveValley(v));
  return order && [order, PLAY];
};

// Arrangements

/** The last step, which plays the history out. */
export const PLAY = 'play';

/**
 * An arrangement of every event, earliest first, or `PLAY`. An arrangement
 * made by a hint carries one more number: how many leading events it confirmed.
 */
export type Step = number[] | typeof PLAY;

function isOrder(o: readonly unknown[], n: number): boolean {
  if (o.length !== n) return false;
  let seen = 0;
  for (const k of o) {
    if (!Number.isInteger(k) || (k as number) < 0 || (k as number) >= n) return false;
    seen |= 1 << (k as number);
  }
  return seen === (1 << n) - 1;
}

type Played = Valley & { steps: readonly Step[] };

export const played = (steps: readonly Step[]) => steps[steps.length - 1] === PLAY;

/** The arrangement in hand and how many leading events hints confirmed. */
export function arrangement({ events, steps }: Played): { order: number[]; sure: number } {
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i];
    if (s !== PLAY) return { order: s.slice(0, events.length), sure: s[events.length] ?? 0 };
  }
  return { order: events.map((_, k) => k), sure: 0 };
}

/** The most arrangements kept, well inside what one move carries. */
const KEPT = 60;

/** The steps once the player has arranged `order`. */
export function arrange(s: Played, order: readonly number[]): Step[] {
  const { sure } = arrangement(s);
  const past = s.steps.filter((x) => x !== PLAY).slice(-KEPT);
  return [...past, sure ? [...order, sure] : order.slice()];
}

/** The first arrangement shown, after the events hints settled. */
export function cleared(s: Played): number[] {
  const { order, sure } = arrangement(s);
  const fixed = order.slice(0, sure);
  return [...fixed, ...s.events.map((_, k) => k).filter((k) => !fixed.includes(k))];
}

/** `order` with the event at `from` moved to `to`. */
export function moved(order: readonly number[], from: number, to: number): number[] {
  const out = order.slice();
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

export function problem(s: Played, step: Step): string {
  if (played(s.steps)) return 'Go back to change the order';
  if (step === PLAY) return '';
  const n = s.events.length;
  if (!Array.isArray(step) || step.length > n + 1 || !isOrder(step.slice(0, n), n))
    return 'Put every event in order once';
  const { order, sure } = arrangement(s);
  if ((step[n] ?? 0) !== sure || sharedSteps(step, order) < sure)
    return 'Those events are already settled';
  return '';
}

export function done(s: Played): boolean {
  return played(s.steps) && !differ(history(s.events, arrangement(s).order), s.today).length;
}

/** Settles the leading events that are right and the first that is wrong. */
export function help(s: Played & { solution: Step[] }): Step[] {
  const answer = s.solution[0] as number[];
  const { order } = arrangement(s);
  const k = sharedSteps(order, answer);
  const past = s.steps.filter((x) => x !== PLAY).slice(-KEPT);
  if (k === answer.length) return [...past, PLAY];
  const next = moved(order, order.indexOf(answer[k]), k);
  const sure = sharedSteps(next, answer);
  return [...past, [...next, sure >= answer.length - 1 ? answer.length : sure]];
}

/** How many steps undo keeps, or -1 when it would take back a hint or there is nothing. */
export function undoTo(s: Played): number {
  const past = s.steps;
  if (!past.length) return -1;
  if (played(past)) return past.length - 1;
  const { sure } = arrangement(s);
  const before = past[past.length - 2] as number[] | undefined;
  return (before?.[s.events.length] ?? 0) === sure ? past.length - 1 : -1;
}

// The week

/** Monday first. The week opens with four events. */
export const WEEK: Strength[] = ['easy', 'easy', 'medium', 'medium', 'medium', 'hard', 'hard'];

/** The stored puzzle for a day. Each level runs through its own puzzles in turn. */
export function forDay(bank: PuzzleBank, day: string): string {
  const d = dayNumber(day) + 3;
  const w = ((d % 7) + 7) % 7;
  const level = WEEK[w];
  const perWeek = WEEK.filter((l) => l === level).length;
  const before = WEEK.slice(0, w).filter((l) => l === level).length;
  const count = bank.count(level);
  return bank.get(level, (((Math.floor(d / 7) * perWeek + before) % count) + count) % count);
}
