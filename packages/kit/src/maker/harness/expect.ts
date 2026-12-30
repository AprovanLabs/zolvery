// The common part of vitest's `expect`, for tests that run in the sandbox.
import { SyncPromise } from './promise';

const show = (v: any): string => {
  let s: string;
  try {
    if (typeof v === 'string') s = JSON.stringify(v);
    else if (v instanceof RegExp || typeof v === 'function' || v === undefined) s = String(v);
    else if (v instanceof Asym) s = v.label;
    else if (v instanceof Error) s = `${v.name}: ${v.message}`;
    else if (v instanceof Map || v instanceof Set) s = `${v.constructor.name}(${show([...v])})`;
    else s = JSON.stringify(v) ?? String(v);
  } catch {
    s = String(v);
  }
  return s.length > 120 ? `${s.slice(0, 117)}...` : s;
};

class Asym {
  constructor(
    readonly label: string,
    readonly fits: (v: any) => boolean,
  ) {}
}

const isObj = (v: any) => typeof v === 'object' && v !== null;

function equal(a: any, b: any, partial = false): boolean {
  if (b instanceof Asym) return b.fits(a);
  if (a instanceof Asym) return a.fits(b);
  if (Object.is(a, b)) return true;
  if (!isObj(a) || !isObj(b)) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    return a.length === b.length && a.every((x, i) => equal(x, b[i], partial));
  }
  if (a instanceof RegExp) return String(a) === String(b);
  if (a instanceof Map || a instanceof Set) {
    return a.constructor === b.constructor && equal([...a], [...b], partial);
  }
  const keys = (o: any) => Object.keys(o).filter((k) => partial || o[k] !== undefined);
  const kb = keys(b);
  if (!partial && keys(a).length !== kb.length) return false;
  return kb.every((k) => (k in a || b[k] === undefined) && equal(a[k], b[k], partial));
}

const at = (o: any, path: string | (string | number)[]) =>
  (Array.isArray(path) ? path : path.split(/[.[\]]/).filter(Boolean)).reduce(
    (v, k) => (v == null ? undefined : v[k]),
    o,
  );

function thrown(v: any, want?: any): boolean {
  let err: any;
  if (typeof v === 'function') {
    try {
      v();
      return false;
    } catch (e) {
      err = e;
    }
  } else err = v;
  if (want === undefined) return true;
  const msg = String(err?.message ?? err);
  if (typeof want === 'string') return msg.includes(want);
  if (want instanceof RegExp) return want.test(msg);
  if (typeof want === 'function') return err instanceof want;
  return msg === want?.message;
}

type Matcher = (a: any, ...args: any[]) => boolean;

const MATCHERS: Record<string, Matcher> = {
  toBe: Object.is,
  toEqual: (a, b) => equal(a, b),
  toStrictEqual: (a, b) => equal(a, b),
  toMatchObject: (a, b) => equal(a, b, true),
  toBeTruthy: (a) => !!a,
  toBeFalsy: (a) => !a,
  toBeNull: (a) => a === null,
  toBeUndefined: (a) => a === undefined,
  toBeDefined: (a) => a !== undefined,
  toBeNaN: Number.isNaN,
  toBeTypeOf: (a, t) => typeof a === t,
  toBeInstanceOf: (a, c) => a instanceof c,
  toBeGreaterThan: (a, b) => a > b,
  toBeGreaterThanOrEqual: (a, b) => a >= b,
  toBeLessThan: (a, b) => a < b,
  toBeLessThanOrEqual: (a, b) => a <= b,
  toBeCloseTo: (a, b, d = 2) => Math.abs(a - b) < 10 ** -d / 2,
  toHaveLength: (a, n) => a?.length === n,
  toHaveProperty: (a, p, ...v) => {
    const got = at(a, p);
    return v.length ? equal(got, v[0]) : got !== undefined;
  },
  toContain: (a, b) => (a instanceof Set ? a.has(b) : a.includes(b)),
  toContainEqual: (a, b) => Array.from(a).some((x) => equal(x, b)),
  toMatch: (a, b) => (typeof b === 'string' ? a.includes(b) : b.test(a)),
  toSatisfy: (a, f) => !!f(a),
  toThrow: thrown,
  toThrowError: thrown,
};

function assertion(actual: any, negate = false, note?: string): any {
  const out: any = {};
  for (const name of Object.keys(MATCHERS)) {
    out[name] = (...args: any[]) => {
      if (MATCHERS[name](actual, ...args) !== negate) return;
      const want = args.length ? `(${args.map(show).join(', ')})` : '';
      const text = `expected ${show(actual)} ${negate ? 'not ' : ''}${name}${want}`;
      throw new Error(note ? `${note}: ${text}` : text);
    };
  }
  if (!negate) {
    out.not = assertion(actual, true, note);
    const later = (rejected: boolean) => {
      const wrap = (neg: boolean): any => {
        const w: any = neg ? {} : { not: wrap(true) };
        for (const name of Object.keys(MATCHERS)) {
          w[name] = (...args: any[]) =>
            SyncPromise.resolve(actual).then(
              (v) => {
                if (rejected) throw new Error(`expected a rejection, got ${show(v)}`);
                assertion(v, neg, note)[name](...args);
              },
              (e) => {
                if (!rejected) throw e;
                assertion(e, neg, note)[name](...args);
              },
            );
        }
        return w;
      };
      return wrap(false);
    };
    Object.defineProperties(out, {
      resolves: { get: () => later(false) },
      rejects: { get: () => later(true) },
    });
  }
  return out;
}

export const expect: any = (actual: any, note?: string) => assertion(actual, false, note);
expect.any = (c: any) =>
  new Asym(`Any<${c.name}>`, (v) =>
    c === String
      ? typeof v === 'string'
      : c === Number
        ? typeof v === 'number'
        : c === Boolean
          ? typeof v === 'boolean'
          : c === Function
            ? typeof v === 'function'
            : v instanceof c,
  );
expect.anything = () => new Asym('Anything', (v) => v != null);
expect.objectContaining = (o: any) => new Asym(show(o), (v) => equal(v, o, true));
expect.arrayContaining = (l: any[]) =>
  new Asym(show(l), (v) => Array.isArray(v) && l.every((x) => v.some((y) => equal(y, x))));
expect.stringContaining = (s: string) =>
  new Asym(show(s), (v) => typeof v === 'string' && v.includes(s));
expect.stringMatching = (r: any) =>
  new Asym(show(r), (v) => typeof v === 'string' && new RegExp(r).test(v));
