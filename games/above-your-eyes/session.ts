import { type Random, refuse } from 'zolvery';
import text from './cards.txt';
import { type Bank, readBank } from './decks';

export const MIX = 'mix';
export const MIXED = {
  id: MIX,
  name: 'Mix of everything',
  hint: 'Give any clue except the answer',
};
/** Decks left out of the mix, since they are played differently. */
const APART = ['act'];
/** Most cards one round can get through. */
export const STACK = 40;
/** Fewest unseen cards a deck needs for another round. */
export const FEWEST = 10;
export const LENGTHS = [30, 60, 90];
export const MOST_ROUNDS = 60;
export const MOST_PLAYERS = 8;

let held: Bank | null = null;
export const bank = (): Bank => {
  held ??= readBank(text);
  return held;
};

export interface Round {
  deck: string;
  /** Cards answered, in order. */
  cards: number[];
  /** One character a card: `1` guessed, `0` passed. */
  marks: string;
  /** The card showing when time ran out, or -1. */
  open: number;
}

export interface State {
  phase: 'pick' | 'play' | 'recap' | 'over';
  seconds: number;
  /** People taking turns. 1 keeps no separate scores. */
  players: number;
  deck: string;
  stack: number[];
  rounds: Round[];
}

export const begin = (): State => ({
  phase: 'pick',
  seconds: 60,
  players: 1,
  deck: '',
  stack: [],
  rounds: [],
});

export const deckOf = (id: string) =>
  id === MIX ? MIXED : (bank().decks.find((d) => d.id === id) ?? MIXED);

/** The deck a card first appears in. */
export const homeOf = (card: number) => bank().decks.find((d) => d.ids.includes(card)) ?? MIXED;

export const score = (r: Round) => {
  let n = 0;
  for (let i = 0; i < r.marks.length; i++) if (r.marks[i] === '1') n++;
  return n;
};

export function totals(rounds: Round[], players: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < players; i++) out.push(0);
  rounds.forEach((r, i) => {
    out[i % players] += score(r);
  });
  return out;
}

export function seenIn(rounds: Round[]): Set<number> {
  const seen = new Set<number>();
  for (const r of rounds) {
    for (const c of r.cards) seen.add(c);
    if (r.open >= 0) seen.add(r.open);
  }
  return seen;
}

/** How many unseen cards each deck holds, the mix included. */
export function leftIn(rounds: Round[]): Record<string, number> {
  const seen = seenIn(rounds);
  const out: Record<string, number> = {};
  const all = new Set<number>();
  for (const d of bank().decks) {
    const mixed = !APART.includes(d.id);
    let n = 0;
    for (const c of d.ids) {
      if (seen.has(c)) continue;
      n++;
      if (mixed) all.add(c);
    }
    out[d.id] = n;
  }
  out[MIX] = all.size;
  return out;
}

/** Unseen cards for one round. The mix takes a few from many decks. */
export function draw(deck: string, seen: Set<number>, random: Random): number[] {
  const { decks } = bank();
  const fresh = (ids: number[]) => ids.filter((c) => !seen.has(c));
  if (deck !== MIX) {
    const d = decks.find((x) => x.id === deck);
    if (!d) return refuse('Pick a deck from the list');
    const ids = fresh(d.ids);
    const out: number[] = [];
    while (out.length < STACK && ids.length) {
      const i = random.int(0, ids.length - 1);
      out.push(ids[i]);
      ids[i] = ids[ids.length - 1];
      ids.pop();
    }
    return out;
  }
  const from = random.shuffle(decks.filter((d) => !APART.includes(d.id)));
  const taken = new Set<number>();
  const out: number[] = [];
  for (let i = 0; out.length < STACK && i < STACK * 20; i++) {
    const ids = from[i % from.length].ids;
    const c = random.pick(ids);
    if (seen.has(c) || taken.has(c)) continue;
    taken.add(c);
    out.push(c);
  }
  // Most cards have been seen, so gather what is left.
  if (out.length < STACK) {
    const rest: number[] = [];
    for (const d of from)
      for (const c of d.ids)
        if (!seen.has(c) && !taken.has(c)) {
          taken.add(c);
          rest.push(c);
        }
    for (const c of random.shuffle(rest)) if (out.length < STACK) out.push(c);
  }
  return out;
}

/** Deals a round. Dealing again before it is recorded replaces cards nobody saw. */
export function deal(s: State, arg: { deck: string; seconds: number; players: number }, r: Random) {
  if (s.rounds.length >= MOST_ROUNDS) refuse('That was the last round');
  const { deck, seconds, players } = arg ?? ({} as typeof arg);
  if (typeof deck !== 'string') refuse('Pick a deck from the list');
  if (!LENGTHS.includes(seconds)) refuse('Pick a round length');
  if (!Number.isInteger(players) || players < 1 || players > MOST_PLAYERS)
    refuse(`Up to ${MOST_PLAYERS} players can take turns`);
  if (s.rounds.length && players !== s.players) refuse('Players stay the same for the game');
  const stack = draw(deck, seenIn(s.rounds), r);
  if (stack.length < FEWEST) refuse('That deck is used up. Pick another');
  s.phase = 'play';
  s.deck = deck;
  s.seconds = seconds;
  s.players = players;
  s.stack = stack;
}

export function record(s: State, marks: string) {
  if (s.phase !== 'play') refuse('Pick a deck first');
  if (typeof marks !== 'string' || marks.length > s.stack.length || /[^01]/.test(marks))
    refuse('Those answers do not fit this round');
  s.rounds.push({
    deck: s.deck,
    cards: s.stack.slice(0, marks.length),
    marks,
    open: marks.length < s.stack.length ? s.stack[marks.length] : -1,
  });
  s.stack = [];
  s.phase = 'recap';
}

/** Corrects one answer of the round just played. */
export function fix(s: State, i: number) {
  if (s.phase !== 'recap') refuse('That round is closed');
  const r = s.rounds[s.rounds.length - 1];
  if (!Number.isInteger(i) || i < 0 || i >= r.marks.length) refuse('No such card');
  r.marks = r.marks.slice(0, i) + (r.marks[i] === '1' ? '0' : '1') + r.marks.slice(i + 1);
}

/** Goes back to the decks, dropping a round that was cut short. */
export function leave(s: State) {
  if (s.phase !== 'recap' && s.phase !== 'play') refuse('Finish a round first');
  s.phase = 'pick';
  s.stack = [];
}

export function finish(s: State) {
  if (s.phase === 'play') refuse('Finish this round first');
  if (!s.rounds.length) refuse('Play a round first');
  s.phase = 'over';
}

export const points = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;

export function verdict(s: State): string {
  const n = s.rounds.length;
  if (s.players > 1) {
    const t = totals(s.rounds, s.players);
    const top = Math.max(...t);
    const who = t.filter((x) => x === top).length;
    return who > 1
      ? `Tied at ${points(top)}`
      : `Player ${t.indexOf(top) + 1} wins with ${points(top)}`;
  }
  const all = totals(s.rounds, 1)[0];
  return `${all} guessed in ${n} ${n === 1 ? 'round' : 'rounds'}`;
}
