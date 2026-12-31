// How words and their nearness are packed. Shared with the generator.

/** Characters safe inside a JSON string. */
export const DIGITS =
  '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!#$%&()*+,-./:;<=>?@[]^_{|}~';
export const BASE = DIGITS.length;
export const SHORTEST = 3;
/** Neighbors kept in exact order. */
export const NEAR = 1200;

const VALUE: Record<string, number> = {};
for (let i = 0; i < BASE; i++) VALUE[DIGITS[i]] = i;
export const digit = (c: string) => VALUE[c] ?? 0;
export const pair = (n: number) => DIGITS[Math.floor(n / BASE)] + DIGITS[n % BASE];
export const unpair = (s: string, i: number) => digit(s[2 * i]) * BASE + digit(s[2 * i + 1]);

/** Base forms a regular inflection may come from, likeliest first. */
export function stems(w: string): string[] {
  const out: string[] = [];
  const n = w.length;
  const cut = (k: number, add = '') => out.push(w.slice(0, n - k) + add);
  const undouble = (k: number) => {
    if (n > k + 2 && w[n - k - 1] === w[n - k - 2]) cut(k + 1);
  };
  if (n < 4) return out;
  if (w.endsWith('ies') || w.endsWith('ied')) cut(3, 'y');
  if (w.endsWith('ves')) {
    cut(3, 'f');
    cut(3, 'fe');
  }
  if (w.endsWith('s') && !w.endsWith('ss')) {
    cut(1);
    if (w.endsWith('es')) cut(2);
  }
  if (w.endsWith('ed')) {
    undouble(2);
    cut(2);
    cut(1);
  }
  if (w.endsWith('ing')) {
    if (w.endsWith('ying')) cut(4, 'ie');
    undouble(3);
    cut(3);
    cut(3, 'e');
  }
  return out;
}
