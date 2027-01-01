import {
  addPoints,
  closeTurn,
  countMarks,
  type Group,
  type GroupDef,
  MIXED_DECK,
  type PartyRoster,
  type PartyTurn,
  partyRoster,
  promptBank,
  type Random,
  readMarks,
  refuse,
  type Settings,
  seenPrompts,
} from 'zolvery';
import text from './prompts.txt';

export const bank = promptBank(text, { mix: { hint: 'A little of everything', figure: 'flame' } });

export type Mode = 'classic' | 'sidestep';
export const TARGETS = [3, 5, 7];
export const GROUP: GroupDef = { players: [4, 12], scoring: ['teams'], teams: 2 };
/** Skips each team has in a round. */
export const SKIPS = 3;
export const STACK = 50;
export const FEWEST = 15;
/** Length of a round, in seconds. */
export const SECONDS: Record<Mode, number> = { classic: 60, sidestep: 90 };

/** Words the clue-giver may not say, or none for a plain card. */
export function offLimits(p: number): string[] {
  const f = bank.fields(p)[1];
  return f ? f.split(',') : [];
}
const isCard = (p: number) => offLimits(p).length > 0;
/** Which prompts a mode deals. */
export const fits = (mode: Mode) => (mode === 'sidestep' ? isCard : undefined);

export interface Round extends PartyTurn {
  /** The team that scored. */
  winner: number;
  /** Ended by a slip with no skips left. */
  slipped: boolean;
  /** Players moved the point by hand. */
  swapped: boolean;
}

export interface State {
  phase: 'setup' | 'play' | 'recap' | 'over';
  roster: PartyRoster;
  mode: Mode;
  target: number;
  deck: string;
  stack: number[];
  rounds: Round[];
}

export const begin = (group: Group | undefined, settings: Settings): State => ({
  phase: 'setup',
  roster: partyRoster(group),
  mode: settings.mode === 'sidestep' ? 'sidestep' : 'classic',
  target: Number(settings.target),
  deck: MIXED_DECK,
  stack: [],
  rounds: [],
});

export const other = (team: number) => 1 - team;

/** The team holding the screen after these marks. */
export const holder = (first: number, marks: string) => (first + countMarks(marks)) % 2;

/** Skips each team has used. */
export function used(first: number, marks: string): number[] {
  const out = [0, 0];
  let at = first;
  for (const m of marks) {
    if (m === '1') at = other(at);
    else out[at]++;
  }
  return out;
}

/** The team that lost the last round starts the next. */
export const starter = (s: State) => {
  const last = s.rounds[s.rounds.length - 1];
  return last ? other(last.winner) : 0;
};

export const finished = (s: State) => s.roster.scores.some((n) => n >= s.target);

export const leftIn = (s: State, deck: string, mode = s.mode) =>
  bank.count(deck, { seen: seenPrompts(s.rounds), where: fits(mode) });

export function deal(s: State, deck: string, random: Random) {
  if (finished(s)) refuse('The game is over');
  if (typeof deck !== 'string' || !bank.deck(deck)) refuse('Pick a deck from the list');
  const seen = seenPrompts(s.rounds);
  const where = fits(s.mode);
  if (bank.count(deck, { seen, where }) < FEWEST) {
    if (!s.rounds.length) refuse('That deck is used up. Pick another');
    deck = MIXED_DECK;
  }
  let stack = bank.draw(deck, STACK, random, { seen, where });
  if (stack.length < FEWEST) stack = bank.draw(deck, STACK, random, { where });
  s.deck = deck;
  s.stack = stack;
  s.phase = 'play';
}

export function record(s: State, arg: string) {
  if (s.phase !== 'play') refuse('Start a round first');
  const marks = readMarks(arg, s.stack.length, s.mode === 'sidestep' ? '10x' : '10');
  const first = starter(s);
  const skips = [0, 0];
  let at = first;
  let slipped = false;
  for (const m of marks) {
    if (slipped) refuse('That round was already over');
    if (m === '1') at = other(at);
    else if (skips[at] < SKIPS) skips[at]++;
    else if (m === 'x') slipped = true;
    else refuse('No skips left');
  }
  const t = closeTurn(s.deck, first, s.stack, marks);
  if (slipped) t.open = -1;
  const winner = other(at);
  s.rounds.push({ ...t, winner, slipped, swapped: false });
  addPoints(s.roster, winner, 1);
  s.stack = [];
  s.phase = 'recap';
}

/** Gives the last round's point to the other team. */
export function swap(s: State) {
  if (s.phase !== 'recap') refuse('That round is closed');
  const r = s.rounds[s.rounds.length - 1];
  addPoints(s.roster, r.winner, -1);
  r.winner = other(r.winner);
  r.swapped = !r.swapped;
  addPoints(s.roster, r.winner, 1);
}

export function finish(s: State) {
  if (s.phase !== 'recap') refuse('Finish a round first');
  s.phase = 'over';
}
