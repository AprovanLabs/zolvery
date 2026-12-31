// Checks that the working shown for an estimate leads to its answer.

const WORDS: Record<string, number> = {
  one: 1,
  once: 1,
  two: 2,
  twice: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  sixteen: 16,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  dozen: 12,
  half: 0.5,
  quarter: 0.25,
  third: 1 / 3,
};
const SCALE: Record<string, number> = {
  hundred: 100,
  thousand: 1e3,
  million: 1e6,
  billion: 1e9,
  trillion: 1e12,
  quadrillion: 1e15,
};

/** Everyday conversions a step may leave unsaid. */
const IMPLIED = [2, 10, 24, 60, 100, 365, 1000, 3600, 8766, 86400, 1e5, 1e6, 1e9, 3.156e7, Math.PI];

/** Every number a text states, in digits or in words. */
export function figures(text: string): number[] {
  const out: number[] = [];
  const t = text.toLowerCase().replace(/(\d),(?=\d{3})/g, '$1');
  const re =
    /(\d+(?:\.\d+)?)(?:\s*(hundred|thousand|million|billion|trillion|quadrillion))?|\b([a-z]+)\b/g;
  for (const m of t.matchAll(re)) {
    if (m[1]) {
      const n = Number(m[1]) * (m[2] ? SCALE[m[2]] : 1);
      out.push(n);
      if (t[m.index + m[0].length] === '%') out.push(n / 100);
    } else if (Object.hasOwn(WORDS, m[3])) out.push(WORDS[m[3]]);
    else if (Object.hasOwn(SCALE, m[3])) out.push(SCALE[m[3]]);
  }
  return out.filter((n) => n > 0);
}

const close = (a: number, b: number, tol: number) => a > 0 && Math.abs(a / b - 1) <= tol;

/**
 * Whether some plain arithmetic on the figures in the working gives the answer:
 * one figure, or a product or quotient of up to three, with at most one
 * everyday conversion.
 */
export function agrees(q: { ask: string; answer: number; steps: string[] }, tol = 0.025): boolean {
  const ok = (v: number) => close(v, q.answer, tol);
  const shown = [...new Set(q.steps.flatMap(figures))];
  if (shown.some(ok)) return true;
  const all = [...new Set([...shown, ...figures(q.ask)])].filter((n) => n !== 1).slice(0, 10);
  const ends = [1, ...IMPLIED, ...IMPLIED.map((c) => 1 / c)];
  const reach = (v: number) => ends.some((c) => ok(v * c));
  const near = (v: number) =>
    [1, 60, 1 / 60, 1e9, 1e-9, 3.156e7, 1 / 3.156e7].some((c) => ok(v * c));
  for (let i = 0; i < all.length; i++) {
    const a = all[i];
    if (reach(a) || ok(a ** 3) || ok(Math.cbrt(a))) return true;
    for (let j = 0; j < all.length; j++) {
      if (i === j) continue;
      const b = all[j];
      if (reach(a / b) || (i < j && reach(a * b)) || ok(a - b) || ok(a + b)) return true;
      for (let k = 0; k < all.length; k++) {
        if (k === i || k === j) continue;
        const c = all[k];
        if (near((a * b) / c) || near(a / b / c) || (i < j && j < k && near(a * b * c)))
          return true;
      }
    }
  }
  return false;
}

const FETCHED = /^World Bank, World Development Indicators/;
const PLAIN = /^(Arithmetic|Unit conversion|Geometry|Great-circle|Typical|Standard|Gregorian)/;

/** Says plainly when figures were recalled and not looked up. */
export function credit(source: string): string {
  if (FETCHED.test(source)) return source;
  const parts = source.split('; ');
  if (
    PLAIN.test(parts[0]) &&
    parts.length > 1 &&
    !PLAIN.test(parts[1]) &&
    /[A-Z]{2}|EPA/.test(parts[1])
  )
    return `${parts[0]}; approximate figures after ${parts.slice(1).join('; ')}`;
  return PLAIN.test(source) ? source : `Approximate figures after ${source}`;
}
