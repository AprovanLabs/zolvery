// The rules of Twins Out, shared by the engine, the bots, and the view.
import {
  anonymousVotes,
  awaitingVotes,
  type Ballot,
  entriesSeen,
  foldText,
  groupEntries,
  MIXED_DECK,
  nearWord,
  promptBank,
  type Random,
  readText,
  refuse,
  type Seat,
  sameWord,
  seatOrder,
  sharesRoot,
  submitEntry,
  type TextLimits,
  togetherResult,
  wordKey,
} from 'zolvery';
import text from './prompts.txt';

/** Each prompt is `word|clues the computer knows|other accepted answers`. */
export const bank = promptBank(text);
export const SOURCE = text;

export const CLUE: TextLimits = { words: 1, shortest: 2, longest: 20, noun: 'clue' };
export const GUESS: TextLimits = {
  words: 3,
  shortest: 2,
  longest: 24,
  digits: false,
  noun: 'guess',
};
/** Times per game that writers of twins may try again, when twins take at least half the clues. */
export const REWRITES = 2;

/** Everyone guesses equally often. */
export const roundsFor = (seats: number) => (seats <= 4 ? seats * 2 : seats);
export const goalFor = (rounds: number) => Math.round(rounds * 0.6);

const split = (s: string | undefined) => (s ? s.split(' ') : []);
export const cluesOf = (p: number) => split(bank.fields(p)[1]);
export const answersOf = (p: number) => {
  const f = bank.fields(p);
  return [f[0], ...split(f[2])];
};

export interface Clue {
  seat: Seat;
  word: string;
  /** Matched another clue and is out. */
  out: boolean;
}

export interface Round {
  guesser: Seat;
  prompt: number;
  clues: Clue[];
  /** Null when the guesser passed or no clue was left. */
  guess: string | null;
  got: boolean;
  /** Whether a rewrite was spent. */
  rewrote: boolean;
}

export type Phase = 'write' | 'rewrite' | 'guess' | 'over';

export interface State {
  seats: number;
  first: Seat;
  deck: number[];
  phase: Phase;
  /** Seats writing now. */
  writers: Seat[];
  entries: Ballot<string>[];
  /** Clues of this round already revealed to the writers. */
  clues: Clue[];
  /** What the guesser sees, shuffled. */
  shown: string[];
  rewrites: number;
  rounds: Round[];
}

export const guesserOf = (s: Pick<State, 'seats' | 'first'>, round: number) =>
  (s.first + round) % s.seats;
const writersOf = (seats: number, guesser: Seat) => seatOrder(seats).filter((i) => i !== guesser);

export function setup(seats: number, random: Random): State {
  const first = random.int(0, seats - 1);
  return {
    seats,
    first,
    deck: bank.draw(MIXED_DECK, roundsFor(seats), random),
    phase: 'write',
    writers: writersOf(seats, first),
    entries: [],
    clues: [],
    shown: [],
    rewrites: REWRITES,
    rounds: [],
  };
}

export function turn(s: State): Seat[] {
  if (s.phase === 'over') return [];
  if (s.phase === 'guess') return [guesserOf(s, s.rounds.length)];
  return awaitingVotes(s.entries, s.writers);
}

/** Why a clue can't be given for `answers`, or null. */
export function clueProblem(
  clue: string,
  answers: readonly string[],
  earlier: readonly Clue[] = [],
): string | null {
  if (sharesRoot(clue, answers[0]) || answers.some((a) => sameWord(clue, a)))
    return 'That clue is too close to the answer';
  if (earlier.some((c) => sameWord(clue, c.word))) return 'That clue was already written';
  return null;
}

/** Whether a guess names the answer. A near miss that is another word in the bank stays wrong. */
export function isRight(guess: string, prompt: number): boolean {
  const answers = answersOf(prompt);
  const key = wordKey(guess);
  if (answers.some((a) => wordKey(a) === key)) return true;
  if (!answers.some((a) => nearWord(guess, a))) return false;
  const plain = foldText(guess).replace(/ /g, '');
  return !SOURCE.includes(`\n${plain}|`);
}

function finish(s: State, guess: string | null) {
  const at = s.rounds.length;
  const prompt = s.deck[at];
  s.rounds.push({
    guesser: guesserOf(s, at),
    prompt,
    clues: s.clues,
    guess,
    got: guess !== null && isRight(guess, prompt),
    rewrote: s.clues.length > s.seats - 1,
  });
  s.entries = [];
  s.clues = [];
  s.shown = [];
  s.phase = at + 1 < s.deck.length ? 'write' : 'over';
  s.writers = s.phase === 'over' ? [] : writersOf(s.seats, guesserOf(s, at + 1));
}

export function write(s: State, seat: Seat, raw: unknown, random: Random) {
  if (s.phase !== 'write' && s.phase !== 'rewrite') refuse("It isn't time for clues");
  if (!s.writers.includes(seat)) refuse("You aren't writing a clue now");
  const word = readText(raw, CLUE).toLowerCase();
  const why = clueProblem(word, answersOf(s.deck[s.rounds.length]), s.clues);
  if (why) refuse(why);
  if (!submitEntry(s.entries, seat, word, s.writers)) return;

  const twins: Seat[] = [];
  for (const g of groupEntries(s.entries)) if (g.seats.length > 1) twins.push(...g.seats);
  twins.sort((a, b) => a - b);
  for (const e of s.entries.slice().sort((a, b) => a.seat - b.seat))
    s.clues.push({ seat: e.seat, word: e.vote, out: twins.includes(e.seat) });
  s.entries = [];

  if (s.phase === 'write' && s.rewrites > 0 && twins.length * 2 >= s.clues.length) {
    s.rewrites--;
    s.phase = 'rewrite';
    s.writers = twins;
    return;
  }
  s.writers = [];
  const left = s.clues.filter((c) => !c.out).map((c) => ({ seat: c.seat, vote: c.word }));
  if (!left.length) return finish(s, null);
  s.shown = anonymousVotes(left, random);
  s.phase = 'guess';
}

/** The guesser's one try. Null passes. */
export function guess(s: State, seat: Seat, raw: unknown) {
  if (s.phase !== 'guess') refuse("It isn't time to guess");
  if (seat !== guesserOf(s, s.rounds.length)) refuse('Someone else is guessing');
  finish(s, raw === null ? null : readText(raw, GUESS).toLowerCase());
}

export const scoreOf = (rounds: readonly { got: boolean }[]) => rounds.filter((r) => r.got).length;

export function end(s: State) {
  if (s.phase !== 'over') return null;
  const n = scoreOf(s.rounds);
  const goal = goalFor(s.deck.length);
  return togetherResult(
    s.seats,
    n,
    goal,
    n >= goal ? `Won together, ${n} of ${s.deck.length} guessed` : `${n} guessed, ${goal} needed`,
  );
}

export interface RoundSeen {
  guesser: Seat;
  prompt: number;
  word: string;
  /** Empty for spectators. */
  clues: Clue[];
  guess: string | null;
  got: boolean;
  rewrote: boolean;
}

export interface View {
  seats: number;
  total: number;
  goal: number;
  phase: Phase;
  guesser: Seat;
  rewrites: number;
  /** The answer, for writers only. */
  prompt: number | null;
  word: string | null;
  answers: string[];
  writers: Seat[];
  ready: boolean[];
  /** This viewer's own sealed clue. */
  mine: string | null;
  /** Clues revealed so far, for writers only. */
  clues: Clue[];
  /** Clues left for the guesser, without authors. */
  shown: string[];
  /** How many clues went out as twins. */
  out: number;
  rounds: RoundSeen[];
}

export function view(s: State, me: Seat | null): View {
  const at = s.rounds.length;
  const over = s.phase === 'over';
  const guesser = guesserOf(s, over ? at - 1 : at);
  const writer = !over && me !== null && me !== guesser;
  const prompt = writer ? s.deck[at] : null;
  const seen = entriesSeen(s.entries, s.seats, me);
  return {
    seats: s.seats,
    total: s.deck.length,
    goal: goalFor(s.deck.length),
    phase: s.phase,
    guesser,
    rewrites: s.rewrites,
    prompt,
    word: prompt === null ? null : bank.text(prompt),
    answers: prompt === null ? [] : answersOf(prompt),
    writers: s.writers,
    ready: seen.ready,
    mine: me === null ? null : seen.entries[me],
    clues: writer ? s.clues : [],
    shown: me === null ? [] : s.shown,
    out: s.clues.filter((c) => c.out).length,
    rounds: s.rounds.map((r) => ({
      ...r,
      word: bank.text(r.prompt),
      clues: me === null ? [] : r.clues,
      guess: me === null ? null : r.guess,
    })),
  };
}
