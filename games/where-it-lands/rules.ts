import {
  addPoints,
  countOf,
  type Group,
  type GroupDef,
  MIXED_DECK,
  type PartyRoster,
  partyResult,
  partyRoster,
  passTurn,
  promptBank,
  type Random,
  refuse,
  turnTaker,
} from 'zolvery';
import text from './prompts.txt';

export const bank = promptBank(text);
export const GROUP: GroupDef = { players: [2, 8], start: 4, scoring: ['together'] };

export const TURNS = 8;
export const MOST = TURNS * 3;
/** The line runs from 0 at the first end to LENGTH at the second. */
export const LENGTH = 100;
/** How far from the spot a guess may land. */
export const DEAD_ON = 5;
export const CLOSE = 15;

export type Hit = 'dead' | 'close' | 'miss';
/** Whether the spot is covered is up to the view, which hides it before guesses. */
export type Phase = 'guess' | 'missed' | 'shown' | 'over';

export interface Turn {
  prompt: number;
  /** Whether the second half of the pair comes first. */
  flipped: boolean;
  spot: number;
  /** Where each guess landed, in order. A second one follows a second clue. */
  guesses: number[];
}

export interface State {
  phase: Phase;
  roster: PartyRoster;
  turn: Turn;
  past: Turn[];
  /** Pairs still to come. */
  deck: number[];
  swapped: boolean;
}

export const endsOf = (t: Turn): [string, string] => {
  const [a, b] = bank.pair(t.prompt);
  return t.flipped ? [b, a] : [a, b];
};

export const hitOf = (spot: number, guess: number): Hit => {
  const off = Math.abs(spot - guess);
  return off <= DEAD_ON ? 'dead' : off <= CLOSE ? 'close' : 'miss';
};

/** Points for each band on the first try and after a second clue. */
export const worth = (tries: number): Record<Hit, number> => ({
  dead: tries > 1 ? 2 : 3,
  close: 1,
  miss: 0,
});

export const lastHit = (t: Turn): Hit => hitOf(t.spot, t.guesses[t.guesses.length - 1]);
export const pointsOf = (t: Turn) => (t.guesses.length ? worth(t.guesses.length)[lastHit(t)] : 0);
export const giver = (s: State) => turnTaker(s.roster);

/** A new turn. The whole dead-on band fits on the line, away from the spot before. */
function deal(deck: number[], before: number | null, random: Random): Turn {
  let spot = random.int(DEAD_ON, LENGTH - DEAD_ON);
  for (let i = 0; i < 6 && before !== null && Math.abs(spot - before) < 12; i++)
    spot = random.int(DEAD_ON, LENGTH - DEAD_ON);
  return { prompt: deck.shift()!, flipped: random.next() < 0.5, spot, guesses: [] };
}

export function begin(random: Random, group?: Group): State {
  const deck = bank.draw(MIXED_DECK, TURNS * 2, random);
  return {
    phase: 'guess',
    roster: partyRoster(group),
    turn: deal(deck, null, random),
    past: [],
    deck,
    swapped: false,
  };
}

const during = (s: State, phase: Phase, why: string) => {
  if (s.phase !== phase) refuse(why);
};

function show(s: State) {
  s.phase = 'shown';
  addPoints(s.roster, giver(s), pointsOf(s.turn));
}

export function swap(s: State) {
  if (s.phase !== 'guess' || s.turn.guesses.length) refuse('The pair stays once guesses begin');
  if (s.swapped) refuse('You can swap once a turn');
  s.turn.prompt = s.deck.shift()!;
  s.swapped = true;
}

export function guess(s: State, at: number) {
  during(s, 'guess', 'There is no guess to make now');
  if (!Number.isInteger(at) || at < 0 || at > LENGTH) refuse('Pick a place on the line');
  s.turn.guesses.push(at);
  if (s.turn.guesses.length === 1 && lastHit(s.turn) === 'miss') s.phase = 'missed';
  else show(s);
}

export function again(s: State) {
  during(s, 'missed', 'A second clue comes only after a miss');
  s.phase = 'guess';
}

export function reveal(s: State) {
  during(s, 'missed', 'Lock in a guess first');
  show(s);
}

export function next(s: State, random: Random) {
  during(s, 'shown', 'Finish this turn first');
  s.past.push(s.turn);
  passTurn(s.roster);
  if (s.past.length >= TURNS) {
    s.phase = 'over';
    return;
  }
  s.turn = deal(s.deck, s.turn.spot, random);
  s.swapped = false;
  s.phase = 'guess';
}

export function rating(n: number): string {
  if (n >= 20) return 'Perfect landing';
  if (n >= 15) return 'Right on target';
  if (n >= 11) return 'Nicely done';
  if (n >= 7) return 'Getting warmer';
  return 'A bumpy landing';
}

export const result = (s: State) =>
  s.phase === 'over'
    ? partyResult(s.roster, { label: `${s.roster.scores[0]} of ${countOf(MOST)}` })
    : null;
