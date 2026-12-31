import { type Random, type Result, refuse, rollDice, type Seat, type Strength } from 'zolvery';

export const DICE = 6;
/** Most rolls in one turn. Reaching it ends the turn with a bank. */
export const MAX_ROLLS = 12;

export interface Ended {
  seat: Seat;
  /** Points banked, or 0 after a bust. */
  banked: number;
  /** Points lost to a bust. */
  lost: number;
  bust: boolean;
  dice: number[];
  kept: number[];
}

export interface State {
  rounds: number;
  /** Rounds begun, from 1. */
  round: number;
  turn: Seat;
  /** Points each seat banked in each finished turn. */
  turns: number[][];
  /** The dice waiting. Empty before the first roll of a turn. */
  dice: number[];
  /** Dice set aside earlier this turn. */
  kept: number[];
  pot: number;
  rolls: number;
  /** Rolls in the whole match. */
  throws: number;
  last: Ended | null;
  over: boolean;
}

export const total = (turns: readonly number[]) => turns.reduce((a, b) => a + b, 0);

function counts(dice: readonly number[]) {
  const c = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dice) c[d]++;
  return c;
}

/** What `n` dice of one face score, or -1 when some of them score nothing. */
function group(face: number, n: number): number {
  if (n === 0) return 0;
  if (n >= 3) return (face === 1 ? 1000 : face * 100) * 2 ** (n - 3);
  if (face === 1) return n * 100;
  if (face === 5) return n * 50;
  return -1;
}

function plain(c: readonly number[]): number {
  let sum = 0;
  for (let f = 1; f <= 6; f++) {
    const g = group(f, c[f]);
    if (g < 0) return 0;
    sum += g;
  }
  return sum;
}

/** A combination that needs all six dice. */
export function combo(dice: readonly number[]): { name: string; points: number } | null {
  if (dice.length !== DICE) return null;
  const c = counts(dice).slice(1);
  if (c.every((n) => n === 1)) return { name: 'Straight', points: 1500 };
  if (c.filter((n) => n === 2).length === 3) return { name: 'Three pairs', points: 750 };
  if (c.filter((n) => n === 3).length === 2) return { name: 'Two triplets', points: 2500 };
  return null;
}

/** What keeping exactly these dice scores, or 0 when any of them scores nothing. */
export function score(dice: readonly number[]): number {
  if (!dice.length) return 0;
  return Math.max(plain(counts(dice)), combo(dice)?.points ?? 0);
}

/** Whether a roll holds anything that scores. */
export function scores(dice: readonly number[]): boolean {
  const c = counts(dice);
  return c[1] > 0 || c[5] > 0 || c.some((n) => n >= 3) || !!combo(dice);
}

/** Every worthwhile way to keep dice from a roll, as lists of indexes. */
export function choices(dice: readonly number[]): number[][] {
  const c = counts(dice);
  let sets: number[][] = [[]];
  for (let f = 1; f <= 6; f++) {
    const at = dice.flatMap((d, i) => (d === f ? [i] : []));
    const sizes = c[f] >= 3 ? [c[f]] : f === 1 || f === 5 ? at.map((_, i) => i + 1) : [];
    if (!sizes.length) continue;
    const next: number[][] = [];
    for (const s of sets) {
      next.push(s);
      for (const n of sizes) next.push(s.concat(at.slice(0, n)));
    }
    sets = next;
  }
  const out = sets.filter((s) => s.length);
  if (combo(dice) && !out.some((s) => s.length === DICE)) out.push(dice.map((_, i) => i));
  return out;
}

/**
 * The choice after pressing die `i`. Dice that score only together move
 * together.
 */
export function toggle(dice: readonly number[], picked: readonly number[], i: number): number[] {
  const face = dice[i];
  const same = dice.flatMap((d, j) => (d === face ? [j] : []));
  const alone = group(face, same.length) > 0;
  const unit = !alone ? dice.map((_, j) => j) : same.length >= 3 ? same : [i];
  if (!alone && !combo(dice)) return picked.slice();
  if (picked.includes(i)) {
    const rest = picked.filter((j) => !unit.includes(j));
    return rest.length && !score(rest.map((j) => dice[j])) ? [] : rest;
  }
  return [...new Set([...picked, ...unit])].sort((a, b) => a - b);
}

export const usable = (dice: readonly number[], i: number) =>
  group(dice[i], dice.filter((d) => d === dice[i]).length) > 0 || !!combo(dice);

export function start(seats: number, rounds: number): State {
  return {
    rounds,
    round: 1,
    turn: 0,
    turns: Array.from({ length: seats }, () => []),
    dice: [],
    kept: [],
    pot: 0,
    rolls: 0,
    throws: 0,
    last: null,
    over: false,
  };
}

function finish(s: State, bust: boolean, random: Random) {
  // Every turn uses up the same chance, so one seed gives everyone the same rolls.
  for (let r = s.rolls; r < MAX_ROLLS; r++) rollDice(random, DICE);
  const banked = bust ? 0 : s.pot;
  s.turns[s.turn].push(banked);
  s.last = {
    seat: s.turn,
    banked,
    lost: bust ? s.pot : 0,
    bust,
    dice: s.dice,
    kept: s.kept,
  };
  s.dice = [];
  s.kept = [];
  s.pot = 0;
  s.rolls = 0;
  if (s.turn + 1 < s.turns.length) s.turn++;
  else if (s.round >= s.rounds) s.over = true;
  else {
    s.turn = 0;
    s.round++;
  }
}

function keep(s: State, picked: unknown) {
  if (!s.dice.length) refuse('Roll first');
  if (!Array.isArray(picked) || !picked.length || picked.length > s.dice.length)
    refuse('Choose dice that score');
  const seen: number[] = [];
  for (const i of picked) {
    if (!Number.isInteger(i) || i < 0 || i >= s.dice.length || seen.includes(i))
      refuse('There is no such die');
    seen.push(i);
  }
  const dice = seen.map((i) => s.dice[i]);
  const points = score(dice);
  if (!points) refuse('Every die you keep must score');
  s.pot += points;
  s.kept = s.kept.concat(dice);
}

export function roll(s: State, picked: unknown, random: Random) {
  if (s.dice.length) {
    if (s.rolls >= MAX_ROLLS) refuse('That was the last roll. Bank your points.');
    keep(s, picked);
    if (s.kept.length === DICE) s.kept = [];
  } else if (!Array.isArray(picked) || picked.length) refuse('Roll before keeping dice');
  s.dice = rollDice(random, DICE)
    .slice(0, DICE - s.kept.length)
    .sort((a, b) => a - b);
  s.rolls++;
  s.throws++;
  if (!scores(s.dice)) finish(s, true, random);
}

export function bank(s: State, picked: unknown, random: Random) {
  keep(s, picked);
  finish(s, false, random);
}

export function outcome(s: State): Result | null {
  if (!s.over) return null;
  const all = s.turns.map(total);
  const top = Math.max(...all);
  if (all.length === 1) return { winners: [0], label: `Banked ${top} points` };
  const winners = all.flatMap((t, i) => (t === top ? [i] : []));
  return { winners: winners.length === all.length ? [] : winners };
}

/** Roughly what rolling on is worth with this many dice, and the chance of a bust. */
const BUST = [0, 0.667, 0.444, 0.278, 0.157, 0.077, 0.023];
const GAIN = [0, 25, 55, 105, 180, 290, 480];

/** Dice to keep, and whether to bank them. */
export function choose(
  s: State,
  strength: Strength,
  random: Random,
): { keep: number[]; bank: boolean } {
  const options = choices(s.dice).map((keep) => ({
    keep,
    points: score(keep.map((i) => s.dice[i])),
    left: DICE - keep.length - s.kept.length || DICE,
  }));
  const most = options.reduce((a, b) => (b.points > a.points ? b : a));
  const full = s.pot + most.points;
  const bankNow = { keep: most.keep, bank: true };
  if (s.rolls >= MAX_ROLLS) return bankNow;

  if (strength === 'easy') {
    const limit = 250 + random.int(0, 8) * 100;
    return most.left < 5 && full >= limit ? bankNow : { keep: most.keep, bank: false };
  }

  const worth = (o: (typeof options)[number]) => {
    const pot = s.pot + o.points;
    return (1 - BUST[o.left]) * pot + GAIN[o.left] * 1.6;
  };
  let best = options.reduce((a, b) => (worth(b) > worth(a) ? b : a));
  if (strength === 'medium') {
    best = most;
    const limit = [0, 300, 300, 400, 800, 2000, 99999][most.left];
    return full >= limit ? bankNow : { keep: most.keep, bank: false };
  }

  if (s.turns.length > 1) {
    const mine = total(s.turns[s.turn]);
    const rival = Math.max(...s.turns.filter((_, i) => i !== s.turn).map(total));
    const behind = rival - mine;
    if (s.round === s.rounds) {
      if (behind >= full) return { keep: best.keep, bank: false };
      if (s.turn === s.turns.length - 1 || full - behind > 800) return bankNow;
    }
    const left = s.rounds - s.round;
    if (left <= 2 && behind > 1500 * (left + 1)) return { keep: best.keep, bank: false };
    if (left <= 2 && -behind > 2500 && full >= 300 && best.left < 6) return bankNow;
  }
  return worth(best) > full ? { keep: best.keep, bank: false } : bankNow;
}
