// The rules of Doodles Astray. Each player starts a chain. Every round the
// chains move one seat along, and players alternate drawing and guessing.
import {
  addToRelay,
  awaitingVotes,
  type Drawing,
  drawingBudget,
  entriesSeen,
  isBlankDrawing,
  MIXED_DECK,
  newRelay,
  pageAuthor,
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
  /** Rounds to play, always even so that every chain ends on a guess. */
  rounds: number;
  phase: Phase;
  /** Whether players write their own starting prompts. */
  own: boolean;
  offers: string[][];
  /** What each chain began with. */
  starts: string[];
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
  links: Link[];
}

export interface View {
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

export const kindOf = (round: number): Kind => (round % 2 ? 'guess' : 'draw');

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

function submit(s: State, seat: Seat, text: string) {
  if (!addToRelay(s.relay, seat, text)) return;
  s.offers = [];
  s.phase = s.relay.round < s.rounds ? kindOf(s.relay.round) : 'reveal';
}

export function draw(s: State, seat: Seat, args: DrawMove) {
  if (s.phase !== 'draw') refuse("It's not time to draw");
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
  if (s.phase !== 'guess') refuse("It's not time to guess");
  submit(s, seat, readText(text, GUESS));
}

/** Steps of one chain in the reveal: its start, each link, then start beside end. */
export const stepsOf = (rounds: number) => rounds + 2;

/** Moves the reveal on. `from` is the step the player saw, so two taps at once move one step. */
export function next(s: State, from: number) {
  if (s.phase !== 'reveal') refuse('The reveal has not started');
  if (from !== s.step) refuse('Someone already moved on');
  if (s.step + 1 >= s.starts.length * stepsOf(s.rounds)) s.phase = 'over';
  else s.step++;
}

/** Ends the shared reveal early, leaving every chain open to look through. */
export function skip(s: State) {
  if (s.phase !== 'reveal') refuse('The reveal has not started');
  s.phase = 'over';
}

function show(s: State, owner: Seat, count = s.rounds): Shown {
  const n = s.starts.length;
  return {
    owner,
    start: s.starts[owner],
    links: s.relay.pages[owner]
      .slice(0, count)
      .map((text, k) => ({ by: pageAuthor(n, owner, k), kind: kindOf(k), text })),
  };
}

export function view(s: State, seat: Seat | null): View {
  const per = stepsOf(s.rounds);
  const seen = entriesSeen(s.relay.entries, s.starts.length, seat);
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
    at: Math.floor(s.step / per),
    chains: [],
  };
  // What players make stays among the players at the table.
  if (seat === null) return v;
  if (playing(s)) {
    v.mine = seen.entries[seat];
    if (s.relay.round === 0) {
      v.offers = s.offers[seat];
      v.chose = s.starts[seat] || null;
    } else v.given = passedTo(s.relay, seat);
  } else if (s.phase === 'reveal') v.chains = [show(s, v.at, s.step % per)];
  else v.chains = s.starts.map((_, i) => show(s, i));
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
