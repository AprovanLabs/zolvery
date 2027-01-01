// The rules of Doodles Astray. Each player starts a chain. Every round the
// chains move one seat along, and players alternate drawing and guessing.
import {
  addToRelay,
  awaitingVotes,
  type Drawing,
  drawingBudget,
  entriesSeen,
  fillRelay,
  isBlankDrawing,
  MIXED_DECK,
  newRelay,
  pageAuthor,
  pageHeld,
  passedTo,
  promptBank,
  type Random,
  type Relay,
  readDrawing,
  readText,
  refuse,
  type Seat,
  type Settings,
  seatOrder,
  type TextLimits,
} from 'zolvery';
import prompts from './prompts.txt';

export const bank = promptBank(prompts);
export const MIN_SEATS = 3;
export const MAX_SEATS = 10;
/** Prompts each player chooses from. */
export const OFFERS = 3;
/** Longest guess or prompt a player may write. */
export const MAX_TEXT = 60;
export const GUESS: TextLimits = { longest: MAX_TEXT, words: 15, noun: 'guess' };
export const PROMPT: TextLimits = { longest: MAX_TEXT, words: 15, noun: 'prompt' };
/** The theme in which players write their own prompts. */
export const OWN = 'own';

export type Kind = 'draw' | 'guess';
export type Phase = Kind | 'reveal' | 'over';

export interface State {
  /** Rounds to play, always even so that a chain nobody missed ends on a guess. */
  rounds: number;
  /** The usual task of this round. A seat's own may differ after a missed link. */
  phase: Phase;
  /** Whether players write their own starting prompts. */
  own: boolean;
  offers: string[][];
  /** What each chain began with. */
  starts: string[];
  /** Missed links are empty. */
  relay: Relay;
  /** Characters one drawing may use. */
  room: number;
  /** How far the shared reveal has come, counted in steps across all chains. */
  step: number;
}

export interface Link {
  by: Seat;
  kind: Kind;
  text: string;
}

export interface Shown {
  /** The seat that started the chain. */
  owner: Seat;
  start: string;
  /** True when the owner missed the first round and the game chose the start. */
  dealt?: true;
  links: Link[];
}

export interface View {
  /** While playing, what this seat does this round. */
  phase: Phase;
  round: number;
  rounds: number;
  room: number;
  own: boolean;
  /** Seats that have submitted this round. */
  ready: boolean[];
  /** Prompts on offer in the first round. */
  offers: string[];
  /** What this seat draws or guesses now. */
  given: string | null;
  /** What this seat submitted this round. */
  mine: string | null;
  /** The prompt this seat chose in the first round. */
  chose: string | null;
  step: number;
  /** Index of the chain on show in the reveal. */
  at: number;
  /** The step within that chain. */
  within: number;
  /** Links in that chain. */
  length: number;
  /** How many chains the reveal shows. */
  total: number;
  /** The chain on show during the reveal, and every chain once over. */
  chains: Shown[];
}

export interface DrawMove {
  drawing: Drawing;
  /** First round only: the index of an offered prompt, or the player's own words. */
  prompt?: number | string;
}

const CAPS: Record<string, number> = { short: 4, standard: 6, long: 8 };

/** Rounds for a table: about once around, at least four, ending on a guess. */
export function roundsFor(seats: number, length: string): number {
  const around = Math.max(4, seats - (seats % 2));
  return Math.min(CAPS[length] ?? 6, around);
}

/** The kind of a chain's `k`th link. */
export const kindOf = (k: number): Kind => (k % 2 ? 'guess' : 'draw');

export function setup(seats: number, settings: Settings, random: Random): State {
  const rounds = roundsFor(seats, String(settings.length));
  const own = settings.theme === OWN;
  const deck = bank.deck(settings.theme)?.id ?? MIXED_DECK;
  const dealt = own ? [] : bank.draw(deck, seats * OFFERS, random).map((p) => bank.text(p));
  const all = seatOrder(seats);
  return {
    rounds,
    phase: 'draw',
    own,
    offers: all.map((i) => dealt.slice(i * OFFERS, (i + 1) * OFFERS)),
    starts: all.map(() => ''),
    relay: newRelay(seats),
    room: drawingBudget((seats * rounds) / 2).size,
    step: 0,
  };
}

const playing = (s: State) => s.phase === 'draw' || s.phase === 'guess';

export const turn = (s: State): Seat[] => {
  const all = seatOrder(s.starts.length);
  return playing(s) ? awaitingVotes(s.relay.entries, all) : all;
};

/** Stands for a link a player missed. */
const MISSED = '';
const missed = (text: string) => text === MISSED;

/** Links made on a chain. Each chain alternates drawing and guessing whatever was missed. */
const made = (s: State, owner: Seat) => s.relay.pages[owner].filter((t) => !missed(t)).length;

/** What `seat` does with the chain it holds. */
const taskOf = (s: State, seat: Seat) => kindOf(made(s, pageHeld(s.relay, seat)));

function advance(s: State) {
  s.offers = [];
  s.phase = s.relay.round < s.rounds ? kindOf(s.relay.round) : 'reveal';
}

function submit(s: State, seat: Seat, text: string) {
  if (addToRelay(s.relay, seat, text)) advance(s);
}

/**
 * Moves on without the players still working. Their links are left out and
 * the next player picks up from the latest one made. A chain nobody started
 * gets a prompt from the bank.
 */
export function carryOn(s: State, absent: Seat[], random: Random) {
  if (!playing(s)) refuse('Nobody is holding up the reveal');
  if (s.relay.round === 0) {
    const spare = s.own ? bank.draw(MIXED_DECK, absent.length, random) : [];
    absent.forEach((seat, i) => {
      s.starts[seat] = s.own ? bank.text(spare[i]) : random.pick(s.offers[seat]);
    });
  }
  fillRelay(s.relay, () => MISSED);
  advance(s);
}

export function draw(s: State, seat: Seat, args: DrawMove) {
  if (!playing(s) || taskOf(s, seat) !== 'draw') refuse("It's not time to draw");
  if (typeof args !== 'object' || args === null || Array.isArray(args))
    refuse('Draw something first');
  const drawing = readDrawing(args.drawing, { size: s.room });
  if (isBlankDrawing(drawing)) refuse('Draw something first');
  if (s.relay.round === 0) {
    const { prompt } = args;
    if (s.own) s.starts[seat] = readText(prompt, PROMPT);
    else {
      if (typeof prompt !== 'number' || !Number.isInteger(prompt) || prompt < 0 || prompt >= OFFERS)
        refuse('Pick something to draw');
      s.starts[seat] = s.offers[seat][prompt];
    }
  }
  submit(s, seat, drawing);
}

export function guess(s: State, seat: Seat, text: string) {
  if (!playing(s) || taskOf(s, seat) !== 'guess') refuse("It's not time to guess");
  submit(s, seat, readText(text, GUESS));
}

/**
 * Steps of one chain in the reveal: its start, each link, then start beside
 * end. A chain left on a drawing ends with that drawing.
 */
export const stepsOf = (links: number) => links + (links % 2 ? 1 : 2);

/** Chains anyone added to, in the order they are revealed. */
const shownChains = (s: State) => seatOrder(s.starts.length).filter((i) => made(s, i) > 0);

export function ending(s: State) {
  const n = shownChains(s).length;
  return `${n} ${n === 1 ? 'chain' : 'chains'} revealed`;
}

/** Where the reveal stands: the index among shown chains and the step within it. */
function place(s: State) {
  const order = shownChains(s);
  let step = s.step;
  for (let at = 0; at < order.length; at++) {
    const links = made(s, order[at]);
    if (step < stepsOf(links)) return { order, at, step, links };
    step -= stepsOf(links);
  }
  return { order, at: 0, step: 0, links: 0 };
}

/** Moves the reveal on. `from` is the step the player saw, so two taps at once move one step. */
export function next(s: State, from: number) {
  if (s.phase !== 'reveal') refuse('The reveal has not started');
  if (from !== s.step) refuse('Someone already moved on');
  const { order, at, step, links } = place(s);
  if (at === order.length - 1 && step === stepsOf(links) - 1) s.phase = 'over';
  else s.step++;
}

/** Ends the shared reveal early, leaving every chain open to look through. */
export function skip(s: State) {
  if (s.phase !== 'reveal') refuse('The reveal has not started');
  s.phase = 'over';
}

function show(s: State, owner: Seat, count = s.rounds): Shown {
  const n = s.starts.length;
  const links: Link[] = [];
  s.relay.pages[owner].forEach((text, k) => {
    if (!missed(text) && links.length < count)
      links.push({ by: pageAuthor(n, owner, k), kind: kindOf(links.length), text });
  });
  const dealt = s.relay.pages[owner][0] === MISSED;
  return { owner, start: s.starts[owner], ...(dealt && { dealt: true as const }), links };
}

export function view(s: State, seat: Seat | null): View {
  const seen = entriesSeen(s.relay.entries, s.starts.length, seat);
  const here = playing(s) ? null : place(s);
  const v: View = {
    phase: s.phase,
    round: Math.min(s.relay.round, s.rounds - 1),
    rounds: s.rounds,
    room: s.room,
    own: s.own,
    ready: seen.ready,
    offers: [],
    given: null,
    mine: null,
    chose: null,
    step: s.step,
    at: here?.at ?? 0,
    within: here?.step ?? 0,
    length: here?.links ?? 0,
    total: here?.order.length ?? s.starts.length,
    chains: [],
  };
  // What players make stays among the players at the table.
  if (seat === null) return v;
  if (!here) {
    v.phase = taskOf(s, seat);
    v.mine = seen.entries[seat];
    if (s.relay.round === 0) {
      v.offers = s.offers[seat];
      v.chose = s.starts[seat] || null;
    } else v.given = passedTo(s.relay, seat, missed) ?? s.starts[pageHeld(s.relay, seat)];
  } else if (s.phase === 'reveal') v.chains = [show(s, here.order[here.at], here.step)];
  else v.chains = here.order.map((i) => show(s, i));
  return v;
}

/** Listed here so that describing the game doesn't read the whole bank. */
export const THEMES = [
  { value: 'animals', label: 'Animal antics' },
  { value: 'food', label: 'Food and drink' },
  { value: 'home', label: 'Around the house' },
  { value: 'places', label: 'Out and about' },
  { value: 'play', label: 'Sports and hobbies' },
  { value: 'weather', label: 'Weather and nature' },
  { value: 'jobs', label: 'People at work' },
  { value: 'silly', label: 'Silly situations' },
];
