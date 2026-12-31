// Rules for Bulls and Cows. A code is four different digits.
import type { Random } from 'zolvery';

export const LENGTH = 4;
export const TRIES = 8;
export const DIGITS = '0123456789';

export interface Guess {
  code: string;
  /** Right digit in the right place. */
  bulls: number;
  /** Right digit in another place. */
  cows: number;
}

export const isCode = (c: unknown): c is string =>
  typeof c === 'string' && /^[0-9]{4}$/.test(c) && new Set(c).size === LENGTH;

export const draw = (random: Random) => random.shuffle(DIGITS.split('')).slice(0, LENGTH).join('');

export function score(code: string, secret: string): Guess {
  let bulls = 0;
  let cows = 0;
  for (let i = 0; i < LENGTH; i++) {
    if (code[i] === secret[i]) bulls++;
    else if (secret.includes(code[i])) cows++;
  }
  return { code, bulls, cows };
}

export const cracked = (g: readonly Guess[]) => g[g.length - 1]?.bulls === LENGTH;
export const over = (g: readonly Guess[]) => cracked(g) || g.length >= TRIES;

export function problem(code: unknown, guesses: readonly Guess[]): string {
  if (typeof code !== 'string' || !/^[0-9]{4}$/.test(code)) return 'Enter four digits';
  if (!isCode(code)) return 'Use four different digits';
  if (guesses.some((g) => g.code === code)) return `You already tried ${code}`;
  return '';
}

export const count = (n: number, one: string) =>
  `${n} ${one}${n === 1 ? '' : one.endsWith('s') ? 'es' : 's'}`;

/** Digits that a guess with no bulls and no cows ruled out. */
export function ruledOut(guesses: readonly Guess[]): Set<string> {
  const out = new Set<string>();
  for (const g of guesses) if (!g.bulls && !g.cows) for (const d of g.code) out.add(d);
  return out;
}

/** A code that agrees with every guess so far. */
export function suggest(guesses: readonly Guess[], random: Random): string {
  if (!guesses.length) return draw(random);
  const seen = guesses.map((g) => {
    const d = g.code.split('').map(Number);
    return { d, mask: d.reduce((m, x) => m | (1 << x), 0), bulls: g.bulls, hits: g.bulls + g.cows };
  });
  const order = random.shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const pick = [0, 0, 0, 0];
  const fits = (k: number) => {
    for (let n = seen.length - 1; n >= 0; n--) {
      const g = seen[n];
      let bulls = 0;
      let hits = 0;
      for (let i = 0; i < k; i++) {
        if (g.d[i] === pick[i]) bulls++;
        if (g.mask & (1 << pick[i])) hits++;
      }
      const rest = LENGTH - k;
      if (bulls > g.bulls || hits > g.hits || bulls + rest < g.bulls || hits + rest < g.hits)
        return false;
    }
    return true;
  };
  const go = (k: number, mask: number): boolean => {
    if (k === LENGTH) return true;
    for (const d of order) {
      if (mask & (1 << d)) continue;
      pick[k] = d;
      if (fits(k + 1) && go(k + 1, mask | (1 << d))) return true;
    }
    return false;
  };
  return go(0, 0) ? pick.join('') : draw(random);
}
