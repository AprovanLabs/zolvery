// Party games played in person on one shared device: prompt banks, scores and
// turns for the game's `group`, and timed turns.
import type {
  GameDef,
  Group,
  GroupDef,
  MoveContext,
  Random,
  Result,
  Scoring,
  Seat,
  Setting,
  Settings,
} from '../api';
import { refuse } from '../core';
import { coopResult, teamSeats } from '../runtime/teams';
import { leaders } from './pad';
import { isSeat } from './roles';

// Prompts

/** Longest prompt that still reads well from across a room. */
export const LONGEST_PROMPT = 44;
/** The id of the deck that mixes every other deck. */
export const MIXED_DECK = 'mix';

/** Prompts with the same key count as the same prompt, in any deck. */
export const promptKey = (text: string): string =>
  text
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/^(the|a|an) /, '')
    .replace(/[\s'’".,:;!?()\-–…]/g, '');

export interface PromptEntry {
  text: string;
  /** The other half of a pair, such as "Canoe" beside "Kayak". */
  pair?: string;
  /** Further fields after the text and pair. */
  more?: string[];
  /** How hard it is, from 1. Defaults to 1. */
  level?: number;
}

/** A deck as an author writes it. */
export interface PromptDeck {
  id: string;
  name: string;
  /** One short line on how to play its prompts. */
  hint?: string;
  /** A `Figure` name shown on its tile. */
  figure?: string;
  /** Keeps the deck out of the mix. */
  apart?: boolean;
  prompts: readonly (string | PromptEntry)[];
}

/** A deck inside a bank. */
export interface PromptShelf {
  id: string;
  name: string;
  hint: string;
  figure: string;
  apart: boolean;
  /** Numbers of its prompts. A prompt in two decks has one number. */
  ids: number[];
}

export interface PromptDraw {
  /** Prompts to leave out, such as those already seen. */
  seen?: ReadonlySet<number> | readonly number[];
  /** Only prompts of this level. */
  level?: number;
  /** Only prompts this accepts. */
  where?: (prompt: number) => boolean;
}

export interface PromptBank {
  readonly decks: readonly PromptShelf[];
  /** The deck that mixes the others. Its id is `mix`. */
  readonly mix: PromptShelf;
  /** How many distinct prompts there are. */
  readonly size: number;
  /** A deck by id, the mix included. */
  deck(id: unknown): PromptShelf | undefined;
  /** The deck a prompt first appears in. */
  home(prompt: number): PromptShelf;
  text(prompt: number): string;
  /** Both halves of a pair. With `random`, in random order. */
  pair(prompt: number, random?: Random): [string, string];
  /** Every field of a prompt, its text first. */
  fields(prompt: number): string[];
  level(prompt: number): number;
  /** How many prompts of a deck could be drawn. */
  count(deck: string, options?: PromptDraw): number;
  /** How many unseen prompts each deck holds, the mix included. */
  left(
    seen?: ReadonlySet<number> | readonly number[],
    where?: (prompt: number) => boolean,
  ): Record<string, number>;
  /** Up to `count` distinct prompts. The mix takes a few from many decks. */
  draw(deck: string, count: number, random: Random, options?: PromptDraw): number[];
}

const lineOf = (p: string | PromptEntry) =>
  typeof p === 'string'
    ? p
    : [p.text, ...(p.pair === undefined ? [] : [p.pair]), ...(p.more ?? [])].join('|');
const levelIn = (p: string | PromptEntry) => (typeof p === 'string' ? 1 : (p.level ?? 1));

/** Writes decks as the text `promptBank` reads, marking prompts that repeat. */
export function writePrompts(decks: readonly PromptDeck[]): string {
  const first = new Map<string, number>();
  const lines: string[] = [];
  let n = 0;
  for (const d of decks) {
    const head = [d.id, d.name, d.hint ?? '', d.figure ?? '', d.apart ? 'apart' : ''];
    while (head.length > 3 && !head[head.length - 1]) head.pop();
    lines.push(`== ${head.join('|')}`);
    let level = 1;
    for (const p of d.prompts) {
      if (levelIn(p) !== level) {
        level = levelIn(p);
        lines.push(`--- ${level}`);
      }
      const line = lineOf(p);
      const k = promptKey(line);
      const was = first.get(k);
      if (was === undefined) first.set(k, n++);
      lines.push(was === undefined ? line : `${line}=${was}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

/** Text up to this length is checked for repeats as it is read. */
const CHECKED = 40_000;

interface Held {
  decks: PromptShelf[];
  mix: PromptShelf;
  lines: string[];
  levels: number[];
  homes: number[];
}

function readPrompts(text: string, mix: Partial<PromptDeck>, check: boolean): Held {
  const decks: PromptShelf[] = [];
  const lines: string[] = [];
  const levels: number[] = [];
  const homes: number[] = [];
  const first = check ? new Map<string, number>() : null;
  let level = 1;
  let at: PromptShelf | null = null;
  for (let line of text.split('\n')) {
    if (check) line = line.trim();
    if (!line) continue;
    const c = line.charCodeAt(0);
    if (c === 61 && line.startsWith('== ')) {
      const [id, name, hint, figure, apart] = line.slice(3).split('|');
      at = {
        id: id.trim(),
        name: (name ?? id).trim(),
        hint: (hint ?? '').trim(),
        figure: (figure ?? '').trim(),
        apart: (apart ?? '').trim() === 'apart',
        ids: [],
      };
      decks.push(at);
      level = 1;
      continue;
    }
    if (c === 45 && line.startsWith('--- ')) {
      level = Number(line.slice(4)) || 1;
      continue;
    }
    if (c === 47 && line.startsWith('//')) continue;
    if (!at) {
      at = { id: 'all', name: 'All prompts', hint: '', figure: '', apart: false, ids: [] };
      decks.push(at);
    }
    const eq = line.indexOf('=');
    let id = eq < 0 ? -1 : Number(line.slice(eq + 1));
    if (eq >= 0 && !(id >= 0 && id < lines.length)) continue;
    if (eq < 0 && first) id = first.get(promptKey(line)) ?? -1;
    if (id < 0) {
      id = lines.push(line) - 1;
      levels.push(level);
      homes.push(decks.length - 1);
      first?.set(promptKey(line), id);
    }
    if (!first || !at.ids.includes(id)) at.ids.push(id);
  }
  const taken = new Uint8Array(lines.length);
  const all: number[] = [];
  for (const d of decks) {
    if (d.apart) continue;
    for (const id of d.ids) {
      if (taken[id]) continue;
      taken[id] = 1;
      all.push(id);
    }
  }
  return {
    decks,
    mix: {
      id: MIXED_DECK,
      name: mix.name ?? 'Mix of everything',
      hint: mix.hint ?? '',
      figure: mix.figure ?? 'question',
      apart: false,
      ids: all,
    },
    lines,
    levels,
    homes,
  };
}

const asSet = (seen?: ReadonlySet<number> | readonly number[]): ReadonlySet<number> | null =>
  !seen ? null : Array.isArray(seen) ? new Set(seen) : (seen as ReadonlySet<number>);

/** Takes up to `count` items in random order, changing `from`. */
function take(from: number[], count: number, random: Random, out: number[]) {
  while (out.length < count && from.length) {
    const i = random.int(0, from.length - 1);
    out.push(from[i]);
    from[i] = from[from.length - 1];
    from.pop();
  }
  return out;
}

/**
 * A bank of prompts in themed decks. Create it once at the top of the file.
 * Text holds one prompt a line under `== id|name|hint|figure`. `Kayak|Canoe`
 * is a pair, and `--- 2` sets the level of the prompts below. Lines without a
 * deck form one deck, `all`. Long text should come from `writePrompts`, which
 * marks repeats ahead of time.
 */
export function promptBank(
  source: string | readonly PromptDeck[],
  options: { mix?: { name?: string; hint?: string; figure?: string } } = {},
): PromptBank {
  let held: Held | null = null;
  const get = (): Held => {
    held ??=
      typeof source === 'string'
        ? readPrompts(source, options.mix ?? {}, source.length <= CHECKED)
        : readPrompts(writePrompts(source), options.mix ?? {}, false);
    return held;
  };
  const deck = (id: unknown) =>
    id === MIXED_DECK ? get().mix : get().decks.find((d) => d.id === id);
  const fields = (p: number) => get().lines[p].split('|');
  const filter = (o: PromptDraw) => {
    const seen = asSet(o.seen);
    const { levels } = get();
    return (p: number) =>
      !seen?.has(p) && (o.level === undefined || levels[p] === o.level) && (!o.where || o.where(p));
  };
  return {
    get decks() {
      return get().decks;
    },
    get mix() {
      return get().mix;
    },
    get size() {
      return get().lines.length;
    },
    deck,
    home: (p) => get().decks[get().homes[p]],
    text(p) {
      const line = get().lines[p];
      const bar = line.indexOf('|');
      return bar < 0 ? line : line.slice(0, bar);
    },
    pair(p, random) {
      const [a, b = ''] = fields(p);
      return random && random.next() < 0.5 ? [b, a] : [a, b];
    },
    fields,
    level: (p) => get().levels[p],
    count(id, o = {}) {
      const d = deck(id);
      if (!d) return 0;
      const ok = filter(o);
      let n = 0;
      for (const p of d.ids) if (ok(p)) n++;
      return n;
    },
    left(seen, where) {
      const ok = seen || where ? filter({ seen, where }) : null;
      const out: Record<string, number> = {};
      for (const d of [...get().decks, get().mix]) {
        let n = ok ? 0 : d.ids.length;
        if (ok) for (const p of d.ids) if (ok(p)) n++;
        out[d.id] = n;
      }
      return out;
    },
    draw(id, count, random, o = {}) {
      const d = deck(id);
      if (!d) return refuse('Pick a deck from the list');
      const ok = filter(o);
      const from = get().decks.filter((x) => !x.apart && x.ids.length);
      if (id !== MIXED_DECK || from.length < 2) return take(d.ids.filter(ok), count, random, []);
      const order = random.shuffle(from);
      const got = new Set<number>();
      const out: number[] = [];
      for (let i = 0; out.length < count && i < count * 20; i++) {
        const p = random.pick(order[i % order.length].ids);
        if (got.has(p) || !ok(p)) continue;
        got.add(p);
        out.push(p);
      }
      // Few prompts fit, so gather what is left.
      if (out.length < count)
        take(
          d.ids.filter((p) => !got.has(p) && ok(p)),
          count,
          random,
          out,
        );
      return out;
    },
  };
}

// Roster and scores

/** The people sharing one device, their scores, and whose turn it is. Plain data for state. */
export interface PartyRoster {
  kind: Scoring;
  /** One name per player or team taking turns. */
  names: string[];
  /** One score per side: per player, per team, or a single one together. */
  scores: number[];
  /** An id for each of `names` that stays the same when others join or leave. */
  ids: number[];
  /** The place in `names` of whoever takes the current or next turn. */
  at: number;
  /** Turns each of `names` has taken. */
  taken: number[];
  /** Names of each team's players. Empty without teams, and empty lists when teams name none. */
  members: string[][];
  /** Names of players who left, by id. */
  gone: Record<number, string>;
}

const membersOf = (g: Group) =>
  g.teams.map((_, t) => teamSeats(t, g.players.length, g.split).map((i) => g.players[i].name));

/** A roster for the group playing, with every score at 0. Call it with `ctx.group`. */
export function partyRoster(group: Group | undefined): PartyRoster {
  if (!group) throw new Error('partyRoster needs a group. Declare `group` in defineGame');
  const { scoring: kind, players, teams } = group;
  const open = kind !== 'teams' && !players.length;
  const names = kind === 'teams' ? teams.slice() : open ? ['Everyone'] : players.map((p) => p.name);
  return {
    kind,
    names,
    scores: kind === 'together' ? [0] : names.map(() => 0),
    ids: kind === 'teams' || open ? names.map((_, i) => i) : players.map((p) => p.id),
    at: 0,
    taken: names.map(() => 0),
    members: membersOf(group),
    gone: {},
  };
}

/**
 * Follows a change of group in place, for `group.change`. Scores stay with
 * their players, newcomers start at 0, and the turn passes on when its taker leaves.
 */
export function regroup(r: PartyRoster, group: Group): void {
  if (r.kind === 'teams') {
    r.members = membersOf(group);
    return;
  }
  if (!group.players.length) return;
  const ids = group.players.map((p) => p.id);
  const was = r.ids;
  let at = -1;
  for (let k = 0; k < was.length && at < 0; k++) at = ids.indexOf(was[(r.at + k) % was.length]);
  was.forEach((id, i) => {
    if (!ids.includes(id)) r.gone[id] = r.names[i];
  });
  const carry = (list: number[]) =>
    ids.map((id) => {
      const i = was.indexOf(id);
      return i < 0 ? 0 : list[i];
    });
  if (r.kind === 'players') r.scores = carry(r.scores);
  r.taken = carry(r.taken);
  r.names = group.players.map((p) => p.name);
  r.ids = ids;
  r.at = Math.max(0, at);
}

/** Whose turn it is, as a place in `names`. `ahead` looks that many turns on. */
export const turnTaker = (r: PartyRoster, ahead = 0): Seat => (r.at + ahead) % r.names.length;

/** Counts the current turn as taken and passes to the next, in place. */
export function passTurn(r: PartyRoster): void {
  r.taken[r.at]++;
  r.at = turnTaker(r, 1);
}

/** Who acts on the current turn: a player's name, "Sam for Blue" on a team, or "Blue" when teams name no players. */
export function takerName(r: PartyRoster): string {
  const name = r.names[r.at];
  const team = r.members[r.at];
  return team?.length ? `${team[r.taken[r.at] % team.length]} for ${name}` : name;
}

/** The place in `names` of an id from `r.ids`, or -1 once that player has left. */
export const placeOf = (r: PartyRoster, id: number): Seat => r.ids.indexOf(id);

/** The name that goes with an id from `r.ids`, also after that player left. */
export function nameOf(r: PartyRoster, id: number): string {
  const i = placeOf(r, id);
  return i < 0 ? (r.gone[id] ?? '') : r.names[i];
}

/** The side that scores for player `who`. */
export const sideOf = (r: PartyRoster, who: Seat): number => (r.kind === 'together' ? 0 : who);

/** Adds points for player `who`, in place. */
export function addPoints(r: PartyRoster, who: Seat, points: number): void {
  if (who >= 0) r.scores[sideOf(r, who)] += points;
}

/** `1 point`, `3 points`. */
export const countOf = (n: number, one = 'point', many = `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;

/**
 * The `coopResult` of a game scored together: all win on reaching `goal`, and
 * without one the game is simply `done`. `label` replaces the wording.
 */
export function togetherResult(
  seats: number,
  score: number,
  goal?: number,
  label?: string,
): Result {
  if (goal === undefined) return coopResult(seats, 'done', label ?? countOf(score));
  const won = score >= goal;
  return coopResult(
    seats,
    won,
    label ?? (won ? `Won together with ${countOf(score)}` : `${score} of ${countOf(goal)} needed`),
  );
}

/**
 * The result of a one-seat party game: "Sam wins with 7 points" or "Tied at 7
 * points". Together, reaching `goal` wins. `label` replaces the wording.
 */
export function partyResult(
  r: PartyRoster,
  { goal, label }: { goal?: number; label?: string } = {},
): Result {
  if (r.kind === 'together') {
    const n = r.scores[0];
    return togetherResult(
      1,
      n,
      goal,
      label ?? (goal === undefined ? countOf(n) : `${n} of ${countOf(goal)}`),
    );
  }
  const top = leaders(r.scores);
  const n = countOf(r.scores[top[0]]);
  return {
    winners: [0],
    label: label ?? (top.length > 1 ? `Tied at ${n}` : `${r.names[top[0]]} wins with ${n}`),
  };
}

// Timed turns

/**
 * One character per prompt answered: `1` got it, `0` passed, `x` broke a rule,
 * `s` stolen by the next side.
 */
export type TurnMark = '1' | '0' | 'x' | 's';

/** Points for each answer. Defaults to 1 for `got` and `steal`, 0 for `pass`, -1 for `foul`. */
export interface TurnWorth {
  got?: number;
  pass?: number;
  foul?: number;
  /** What the next side earns for a steal. */
  steal?: number;
}

/** A finished turn. */
export interface PartyTurn {
  deck: string;
  /** The id of the player or team who took it. See `nameOf` and `placeOf`. */
  who: number;
  /** The id of whoever may steal. */
  thief?: number;
  /** Prompts answered, in order. */
  prompts: number[];
  marks: string;
  /** The prompt showing when time ran out, or -1. */
  open: number;
}

/** How many answers of one kind `marks` holds. */
export function countMarks(marks: string, mark: TurnMark = '1'): number {
  let n = 0;
  for (let i = 0; i < marks.length; i++) if (marks[i] === mark) n++;
  return n;
}

type WorthOf = TurnWorth | ((prompt: number) => TurnWorth);
const worthOf = (w: WorthOf, p: number) => (typeof w === 'function' ? w(p) : w);

/** Points the turn's taker earned. `worth` may depend on the prompt, as for levels. */
export function turnPoints(t: Pick<PartyTurn, 'prompts' | 'marks'>, worth: WorthOf = {}): number {
  let n = 0;
  for (let i = 0; i < t.marks.length; i++) {
    const w = worthOf(worth, t.prompts[i]);
    const m = t.marks[i];
    if (m === '1') n += w.got ?? 1;
    else if (m === '0') n += w.pass ?? 0;
    else if (m === 'x') n += w.foul ?? -1;
  }
  return n;
}

/** Adds a turn's points to the roster in place. Steals go to the next side. */
export function scoreTurn(r: PartyRoster, t: PartyTurn, worth: WorthOf = {}): void {
  const who = placeOf(r, t.who);
  addPoints(r, who, turnPoints(t, worth));
  const thief = placeOf(r, t.thief ?? r.ids[(who + 1) % r.ids.length]);
  for (let i = 0; i < t.marks.length; i++)
    if (t.marks[i] === 's') addPoints(r, thief, worthOf(worth, t.prompts[i]).steal ?? 1);
}

/** Checks answers from a move against the prompts dealt. Refuses anything else. */
export function readMarks(marks: unknown, dealt: number, allowed = '10'): string {
  if (typeof marks !== 'string' || marks.length > dealt)
    refuse('Those answers do not fit this turn');
  for (let i = 0; i < marks.length; i++)
    if (!allowed.includes(marks[i])) refuse('Those answers do not fit this turn');
  return marks;
}

/** The finished turn for answers to the prompts dealt. `who` is an id from `r.ids`. */
export function closeTurn(
  deck: string,
  who: number,
  dealt: readonly number[],
  marks: string,
): PartyTurn {
  return {
    deck,
    who,
    prompts: dealt.slice(0, marks.length),
    marks,
    open: marks.length < dealt.length ? dealt[marks.length] : -1,
  };
}

/**
 * Corrects answer `i` of a turn in place, moving to the next of `cycle`.
 * `late` lists what the prompt left open may become, such as `1` or `s1`.
 */
export function fixMark(t: PartyTurn, i: unknown, cycle = '10', late = ''): void {
  const end = t.marks.length - 1;
  if (late && i === t.marks.length && t.open >= 0) {
    t.prompts.push(t.open);
    t.marks += late[0];
    t.open = -1;
    return;
  }
  if (!isSeat(i, t.marks.length)) refuse('No such prompt');
  const was = t.marks[i];
  if (late && i === end && t.open < 0 && (was === 's' || cycle === '')) {
    const next = late[late.indexOf(was) + 1];
    if (next) t.marks = t.marks.slice(0, i) + next;
    else {
      t.open = t.prompts.pop()!;
      t.marks = t.marks.slice(0, i);
    }
    return;
  }
  const next = cycle[(cycle.indexOf(was) + 1) % cycle.length] ?? was;
  t.marks = t.marks.slice(0, i) + next + t.marks.slice(i + 1);
}

/** Every prompt shown in these turns. */
export function seenPrompts(turns: readonly PartyTurn[]): Set<number> {
  const seen = new Set<number>();
  for (const t of turns) {
    for (const p of t.prompts) seen.add(p);
    if (t.open >= 0) seen.add(t.open);
  }
  return seen;
}

// A whole game of timed turns

export type PartyValue = number | string;
export type PartyChoices = Record<string, PartyValue>;

/**
 * A `choice` setting from plain values, numbers included. Read a number back
 * with `Number(settings.id)`.
 */
export function choiceSetting(
  label: string,
  options: readonly (PartyValue | { value: PartyValue; label: string })[],
  start?: PartyValue,
  description?: string,
): Setting {
  const list = options.map((o) =>
    typeof o === 'object'
      ? { value: String(o.value), label: o.label }
      : { value: String(o), label: String(o) },
  );
  return {
    type: 'choice',
    label,
    ...(description ? { description } : {}),
    options: list,
    default: String(start ?? list[0].value),
  };
}

/** A choice offered in the game's settings. */
export interface PartyOption {
  label: string;
  /** One sentence for newcomers. */
  description?: string;
  options: readonly (PartyValue | { value: PartyValue; label: string })[];
  /** Defaults to the first option. */
  start?: PartyValue;
  /** May change between turns. */
  anytime?: boolean;
}

/** How one turn is played. */
export interface TurnPlan {
  /** The turn ends after this many are got. Unlimited when left out. */
  limit?: number;
  /** Most passes. Unlimited when left out. */
  passes?: number;
  /** Before the clock starts, the player privately picks one of this many prompts. */
  choose?: number;
  /** Offers one prompt of each level to pick from, in place of `choose`. */
  levels?: readonly number[];
  /** Deals only prompts of these levels, such as quick ones for a turn of many. */
  pool?: readonly number[];
  /** Adds an answer for a broken rule. */
  foul?: boolean;
  /** Lets the prompt left open be credited afterward. */
  late?: boolean;
  /** When time runs out, the next side may steal the open prompt. */
  steal?: boolean;
}

export interface PartyState<X extends object = object> {
  phase: 'pick' | 'play' | 'recap' | 'over';
  roster: PartyRoster;
  /** Includes `seconds` and `rounds`. */
  choices: PartyChoices;
  deck: string;
  /** Prompts dealt for the turn under way. */
  stack: number[];
  turns: PartyTurn[];
  extra: X;
}

export interface PartySetup<X extends object = object> {
  name: string;
  description: string;
  bank: PromptBank;
  /** Turn lengths offered, in seconds. Defaults to 30, 60, and 90. */
  seconds?: readonly number[];
  /** The length chosen at first. Defaults to 60 or the first. */
  startSeconds?: number;
  /** Who may play, as in a game's `group`. Defaults to 2 to 8 players, alone or in teams. */
  group?: Omit<GroupDef, 'change' | 'hold' | 'anytime'>;
  /** Turns each player takes, offered as a choice. Without it play goes on until ended. */
  rounds?: readonly number[];
  startRounds?: number;
  /** Points everyone together aims for. */
  goal?: number;
  /** Further choices, read in `plan` and `worth`. */
  options?: Record<string, PartyOption>;
  plan?: TurnPlan | ((choices: PartyChoices) => TurnPlan);
  worth?: TurnWorth | ((prompt: number, choices: PartyChoices) => TurnWorth);
  /** Most prompts dealt for one turn. Defaults to 40. */
  stack?: number;
  /** Fewest unseen prompts a deck needs. Defaults to 10. */
  fewest?: number;
  /** Offers the mix of every deck. Defaults to true with several decks. */
  mix?: boolean;
  /** Extra state kept in `s.extra`. */
  extra?: (random: Random) => X;
  /** Runs after a turn is recorded or corrected, once scores are counted. */
  after?: (s: PartyState<X>) => void;
  /** Whether every turn has been played. */
  done?: (s: PartyState<X>) => boolean;
  /** The result. Defaults to `partyResult`. */
  result?: (s: PartyState<X>) => Result;
}

/** What the `record` move takes: marks, with the index of the prompt picked when offered a choice. */
export type PartyAnswers = string | { marks: string; pick: number };

export type PartyMoves<S> = {
  deal: (s: S, deck: string, ctx: MoveContext) => void;
  record: (s: S, arg: PartyAnswers) => void;
  fix: (s: S, i: number) => void;
  leave: (s: S) => void;
  finish: (s: S) => void;
};
export type PartyRules<X extends object = object> = Omit<
  GameDef<PartyState<X>, PartyMoves<PartyState<X>>>,
  'view'
>;

/** A game made by `partyGame`. Give `rules` to `defineGame` and the whole to `<PartyView>`. */
export interface PartyGame<X extends object = object> {
  rules: PartyRules<X>;
  bank: PromptBank;
  fewest: number;
  goal?: number;
  /** Whether the mix of every deck is offered. */
  mixed(): boolean;
  plan(choices: PartyChoices, roster: PartyRoster): TurnPlan;
  points(s: PartyState<X>, t: Pick<PartyTurn, 'prompts' | 'marks'>): number;
  /** What one prompt is worth when got. */
  worth(s: PartyState<X>, prompt: number): number;
  /** Whether no more turns may be played. */
  done(s: PartyState<X>): boolean;
  /** Total turns in the game, or 0 when open-ended. */
  length(s: PartyState<X>): number;
}

const MOST_TURNS = 128;
const optionValue = (o: PartyValue | { value: PartyValue }) =>
  typeof o === 'object' ? o.value : o;
const offers = (p: TurnPlan) => p.levels?.length ?? p.choose ?? 0;
const dealtOne = (p: TurnPlan) => offers(p) > 0 || (p.limit === 1 && p.passes === 0 && !p.foul);

/** The marks a turn may record, and how its recap may correct them. */
export function turnMarks(p: TurnPlan): { allowed: string; cycle: string; late: string } {
  const allowed = `1${p.passes === 0 || offers(p) ? '' : '0'}${p.foul ? 'x' : ''}${p.steal ? 's' : ''}`;
  if (dealtOne(p)) return { allowed, cycle: '', late: `${p.steal ? 's' : ''}1` };
  return {
    allowed,
    cycle: `10${p.foul ? 'x' : ''}`,
    late: `${p.steal ? 's' : ''}${p.late ? '1' : ''}`,
  };
}

/**
 * A party game of timed turns on one device: pick a deck, play against the
 * clock, review, and pass on. Write `export const game = defineGame(party.rules)`.
 */
export function partyGame<X extends object = object>(o: PartySetup<X>): PartyGame<X> {
  type S = PartyState<X>;
  const { bank } = o;
  const stackSize = o.stack ?? 40;
  const fewest = o.fewest ?? 10;
  const seconds = o.seconds ?? [30, 60, 90];
  const group = o.group ?? {
    players: [2, 8] as [number, number],
    scoring: ['players', 'teams'] as const,
  };
  const options: Record<string, PartyOption> = {};
  const first: PartyChoices = {
    seconds: o.startSeconds ?? (seconds.includes(60) ? 60 : seconds[0]),
    rounds: o.startRounds ?? o.rounds?.[0] ?? 0,
  };
  if (seconds.length > 1)
    options.seconds = {
      label: 'Turn length',
      options: seconds.map((v) => ({ value: v, label: `${v}s` })),
      start: first.seconds,
      anytime: !o.rounds,
    };
  if (o.rounds && o.rounds.length > 1)
    options.rounds = { label: 'Turns each', options: o.rounds, start: first.rounds };
  for (const k of Object.keys(o.options ?? {})) options[k] = o.options![k];
  const settings: Record<string, Setting> = {};
  const anytime: string[] = [];
  for (const k of Object.keys(options)) {
    const opt = options[k];
    first[k] = opt.start ?? optionValue(opt.options[0]);
    settings[k] = choiceSetting(opt.label, opt.options, first[k], opt.description);
    if (opt.anytime) anytime.push(k);
  }
  const chosen = (given: Settings): PartyChoices => {
    const out = { ...first };
    for (const k of Object.keys(options)) {
      const hit = options[k].options.find((x) => String(optionValue(x)) === given[k]);
      if (hit !== undefined) out[k] = optionValue(hit);
    }
    return out;
  };

  const plan = (choices: PartyChoices, r: PartyRoster): TurnPlan => {
    const p = typeof o.plan === 'function' ? o.plan(choices) : (o.plan ?? {});
    return p.steal && (r.kind === 'together' || r.names.length < 2) ? { ...p, steal: false } : p;
  };
  const worth = (s: S): WorthOf => {
    const w = o.worth ?? {};
    return typeof w === 'function' ? (p) => w(p, s.choices) : w;
  };
  // Everyone still playing gets every turn, whoever joined or left.
  const owed = (s: S) =>
    s.roster.taken.reduce((n, t) => n + Math.max(0, Number(s.choices.rounds) - t), 0);
  const length = (s: S) => (o.rounds ? Math.min(MOST_TURNS, s.turns.length + owed(s)) : 0);
  const done = (s: S) =>
    s.turns.length >= MOST_TURNS || (o.done ? o.done(s) : !!o.rounds && !owed(s));
  // Skips anyone who has had all their turns.
  const settleTurn = (s: S) => {
    if (!o.rounds || o.done || !owed(s)) return;
    while (s.roster.taken[s.roster.at] >= Number(s.choices.rounds))
      s.roster.at = turnTaker(s.roster, 1);
  };
  const tally = (s: S) => {
    s.roster.scores = s.roster.scores.map(() => 0);
    for (const t of s.turns) scoreTurn(s.roster, t, worth(s));
    o.after?.(s);
  };

  const draw = (s: S, deck: string, random: Random): number[] => {
    const p = plan(s.choices, s.roster);
    const seen = seenPrompts(s.turns);
    if (bank.count(deck, { seen }) < fewest) refuse('That deck is used up. Pick another');
    if (!p.levels) {
      const count = offers(p) || stackSize;
      const pool = p.pool;
      if (pool) {
        const fit = bank.draw(deck, count, random, {
          seen,
          where: (x) => pool.includes(bank.level(x)),
        });
        if (fit.length) return fit;
      }
      return bank.draw(deck, count, random, { seen });
    }
    const out: number[] = [];
    for (const level of p.levels) {
      let [got] = bank.draw(deck, 1, random, { seen, level });
      if (got === undefined) [got] = bank.draw(deck, 1, random, { seen });
      if (got === undefined) break;
      out.push(got);
      seen.add(got);
    }
    return out;
  };

  const rules: PartyRules<X> = {
    name: o.name,
    description: o.description,
    settings,
    group: {
      ...group,
      anytime,
      hold: (s) => s.phase === 'play' && 'Finish this turn first',
      change(s, { group: now }, { settings: given }) {
        regroup(s.roster, now);
        s.choices = chosen(given);
        settleTurn(s);
      },
    },
    setup: ({ random, group: now, settings: given }) => ({
      phase: 'pick',
      roster: partyRoster(now),
      choices: chosen(given),
      deck: '',
      stack: [],
      turns: [],
      extra: (o.extra ? o.extra(random) : {}) as X,
    }),
    moves: {
      deal(s, deck, { random }) {
        if (done(s)) refuse('That was the last turn');
        if (typeof deck !== 'string' || !bank.deck(deck)) refuse('Pick a deck from the list');
        const stack = draw(s, deck, random);
        if (!stack.length) refuse('That deck is used up. Pick another');
        s.phase = 'play';
        s.deck = deck;
        s.stack = stack;
      },
      record(s, arg) {
        if (s.phase !== 'play') refuse('Pick a deck first');
        const p = plan(s.choices, s.roster);
        let dealt = s.stack;
        let given: unknown = arg;
        if (offers(p)) {
          const a = (arg ?? {}) as { marks: string; pick: number };
          if (!isSeat(a.pick, dealt.length)) refuse('Pick a prompt first');
          dealt = [dealt[a.pick]];
          given = a.marks;
        }
        const marks = readMarks(given, dealt.length, turnMarks(p).allowed);
        const got = countMarks(marks);
        const full = p.limit !== undefined && got >= p.limit;
        if (full && (got > p.limit! || marks[marks.length - 1] !== '1'))
          refuse('Those answers do not fit this turn');
        if (marks.slice(0, -1).includes('s')) refuse('Those answers do not fit this turn');
        if (p.passes !== undefined && countMarks(marks, '0') > p.passes) refuse('Too many passes');
        const r = s.roster;
        const t = closeTurn(s.deck, r.ids[turnTaker(r)], dealt, marks);
        t.thief = r.ids[turnTaker(r, 1)];
        if (full) t.open = -1;
        passTurn(r);
        settleTurn(s);
        s.turns.push(t);
        s.stack = [];
        s.phase = 'recap';
        tally(s);
      },
      fix(s, i) {
        if (s.phase !== 'recap') refuse('That turn is closed');
        const { cycle, late } = turnMarks(plan(s.choices, s.roster));
        fixMark(s.turns[s.turns.length - 1], i, cycle, late);
        tally(s);
      },
      leave(s) {
        if (s.phase !== 'recap' && s.phase !== 'play') refuse('Finish a turn first');
        s.phase = 'pick';
        s.stack = [];
      },
      finish(s) {
        if (s.phase === 'play') refuse('Finish this turn first');
        if (!s.turns.length) refuse('Play a turn first');
        s.phase = 'over';
      },
    },
    end: (s) =>
      s.phase === 'over'
        ? o.result
          ? o.result(s)
          : partyResult(s.roster, { goal: o.goal })
        : null,
    bot(s, { random }) {
      if (s.phase === 'play') {
        const p = plan(s.choices, s.roster);
        if (offers(p)) return ['record', { marks: random.next() < 0.7 ? '1' : '', pick: 0 }];
        let marks = '';
        let got = 0;
        let passed = 0;
        for (let i = 0; i < Math.min(8, s.stack.length) && got < (p.limit ?? 99); i++) {
          if (random.next() < 0.7 || passed >= (p.passes ?? 99)) {
            marks += '1';
            got++;
          } else {
            marks += '0';
            passed++;
          }
        }
        return ['record', marks];
      }
      const n = s.turns.length;
      if (done(s) || n >= (o.rounds || o.done ? 24 : Math.max(2, s.roster.names.length)))
        return ['finish'];
      const left = bank.left(seenPrompts(s.turns));
      const open = bank.decks.filter((d) => left[d.id] >= fewest);
      if (!open.length) return n ? ['finish'] : null;
      return ['deal', random.pick(open).id];
    },
  };

  return {
    rules,
    bank,
    fewest,
    goal: o.goal,
    mixed: () => o.mix ?? bank.decks.length > 1,
    plan,
    points: (s, t) => turnPoints(t, worth(s)),
    worth: (s, p) => worthOf(worth(s), p).got ?? 1,
    done,
    length,
  };
}
