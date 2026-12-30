// Math functions built only from operations IEEE 754 rounds exactly, so every
// JavaScript engine computes the same bits. The compiler gives this object to
// real-time games in place of `Math`.

const native = Math;
const { abs, floor, ceil, trunc, sqrt } = native;

const { PI, LN2 } = native;
const HALF_PI = 1.5707963267948966;
// Half of pi in two parts, for accurate range reduction.
const P1 = 1.5707963267341256;
const P2 = 6.077100506506192e-11;

const bits = new DataView(new ArrayBuffer(8));

/** 2 ** n for whole n. */
function pow2(n: number): number {
  if (n > 1023) return n > 2200 ? Infinity : pow2(1023) * pow2(n - 1023);
  if (n < -1022) return n < -2200 ? 0 : pow2(-1022) * pow2(n + 1022);
  bits.setUint32(0, (n + 1023) << 20);
  bits.setUint32(4, 0);
  return bits.getFloat64(0);
}

function kernelSin(x: number) {
  const z = x * x;
  let p = 1.58969099521155e-10;
  p = p * z - 2.5050760253406863e-8;
  p = p * z + 2.7557313707070068e-6;
  p = p * z - 1.984126982985795e-4;
  p = p * z + 8.33333333332249e-3;
  p = p * z - 1.6666666666666632e-1;
  return x + x * z * p;
}

function kernelCos(x: number) {
  const z = x * x;
  let p = -1.1359647557788195e-11;
  p = p * z + 2.087572321298175e-9;
  p = p * z - 2.7557314351390663e-7;
  p = p * z + 2.480158728947673e-5;
  p = p * z - 1.388888888887411e-3;
  p = p * z + 4.16666666666666e-2;
  return 1 - 0.5 * z + z * z * p;
}

function trig(x: number, turn: number) {
  if (!Number.isFinite(x)) return NaN;
  const k = floor(x / HALF_PI + 0.5);
  const r = x - k * P1 - k * P2;
  const q = (((k + turn) % 4) + 4) % 4;
  return q === 0 ? kernelSin(r) : q === 1 ? kernelCos(r) : q === 2 ? -kernelSin(r) : -kernelCos(r);
}

const sin = (x: number) => (x === 0 ? x : trig(+x, 0));
const cos = (x: number) => trig(+x, 1);
const tan = (x: number) => (x === 0 ? x : trig(+x, 0) / trig(+x, 1));

function atan(x: number): number {
  x = +x;
  if (Number.isNaN(x) || x === 0) return x;
  let a = abs(x);
  if (a === Infinity) return x < 0 ? -HALF_PI : HALF_PI;
  // Halve the angle twice so the series converges quickly.
  const big = a > 1;
  if (big) a = 1 / a;
  a = a / (1 + sqrt(1 + a * a));
  a = a / (1 + sqrt(1 + a * a));
  const z = a * a;
  let p = 0;
  for (let n = 25; n >= 1; n -= 2) p = 1 / n - z * p;
  let r = 4 * a * p;
  if (big) r = HALF_PI - r;
  return x < 0 ? -r : r;
}

function atan2(y: number, x: number): number {
  y = +y;
  x = +x;
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  const negY = y < 0 || (y === 0 && 1 / y < 0);
  const negX = x < 0 || (x === 0 && 1 / x < 0);
  const sign = (v: number) => (negY ? -v : v);
  if (y === 0) return negX ? sign(PI) : y;
  if (x === 0) return sign(HALF_PI);
  if (abs(x) === Infinity && abs(y) === Infinity) return sign(negX ? (3 * PI) / 4 : PI / 4);
  if (abs(x) === Infinity) return sign(negX ? PI : 0);
  if (abs(y) === Infinity) return sign(HALF_PI);
  const r = atan(abs(y / x));
  return sign(negX ? PI - r : r);
}

function asin(x: number) {
  x = +x;
  if (abs(x) > 1) return NaN;
  return x === 0 ? x : atan2(x, sqrt((1 - x) * (1 + x)));
}

function acos(x: number) {
  x = +x;
  if (abs(x) > 1) return NaN;
  return 2 * atan2(sqrt((1 - x) / 2), sqrt((1 + x) / 2));
}

/** e ** r - 1 for small r. */
function kernelExpm1(r: number) {
  let p = 1 / 6227020800;
  for (let n = 13; n >= 2; n--) p = (1 + r * p) / n;
  return r + r * r * p;
}

const L1 = 6.931471803691238e-1;
const L2 = 1.9082149292705877e-10;

function exp(x: number) {
  x = +x;
  if (Number.isNaN(x) || x === Infinity) return x;
  if (x > 710) return Infinity;
  if (x < -746) return 0;
  const k = floor(x / LN2 + 0.5);
  const r = x - k * L1 - k * L2;
  return (1 + kernelExpm1(r)) * pow2(k);
}

function expm1(x: number) {
  x = +x;
  if (x === 0 || Number.isNaN(x)) return x;
  return abs(x) < 0.5 ? kernelExpm1(x) : exp(x) - 1;
}

/** 2 atanh(s) for small s. */
function atanh2(s: number) {
  const z = s * s;
  let p = 0;
  for (let n = 27; n >= 1; n -= 2) p = 1 / n + z * p;
  return 2 * s * p;
}

/** Splits a positive finite x into [mantissa in [0.7, 1.42), exponent]. */
function split(x: number): [number, number] {
  let e = 0;
  if (x < 2.2250738585072014e-308) {
    x *= 18014398509481984;
    e = -54;
  }
  bits.setFloat64(0, x);
  const hi = bits.getUint32(0);
  e += ((hi >>> 20) & 0x7ff) - 1023;
  bits.setUint32(0, (hi & 0xfffff) | (1023 << 20));
  let m = bits.getFloat64(0);
  if (m > native.SQRT2) {
    m /= 2;
    e++;
  }
  return [m, e];
}

function logarithm(x: number, scale: number, per: number) {
  x = +x;
  if (Number.isNaN(x) || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return x;
  const [m, e] = split(x);
  return e * per + atanh2((m - 1) / (m + 1)) * scale;
}

const log = (x: number) => logarithm(x, 1, LN2);
const log2 = (x: number) => logarithm(x, native.LOG2E, 1);
const log10 = (x: number) => logarithm(x, native.LOG10E, 0.3010299956639812);

function log1p(x: number) {
  x = +x;
  if (x === 0 || Number.isNaN(x)) return x;
  return abs(x) < 0.4 ? atanh2(x / (2 + x)) : log(1 + x);
}

function pow(x: number, y: number): number {
  x = +x;
  y = +y;
  if (Number.isNaN(y)) return NaN;
  if (y === 0) return 1;
  if (Number.isNaN(x)) return NaN;
  const whole = floor(y) === y && abs(y) !== Infinity;
  const odd = whole && abs(y % 2) === 1;
  const a = abs(x);
  if (abs(y) === Infinity) {
    if (a === 1) return NaN;
    return a > 1 === y > 0 ? Infinity : 0;
  }
  if (a === Infinity || a === 0) {
    const r = (a === 0) === y > 0 ? 0 : Infinity;
    return odd && (x < 0 || 1 / x < 0) ? -r : r;
  }
  if (x < 0 && !whole) return NaN;
  let r: number;
  if (whole && abs(y) <= 1024) {
    let n = abs(y);
    let b = a;
    r = 1;
    while (n > 0) {
      if (n % 2 === 1) r *= b;
      n = floor(n / 2);
      if (n > 0) b *= b;
    }
    if (y < 0) r = 1 / r;
  } else if (y === 0.5) r = sqrt(a);
  else r = exp(y * log(a));
  return x < 0 && odd ? -r : r;
}

function hypot(...v: number[]) {
  let top = 0;
  let nan = false;
  for (const n of v) {
    const a = abs(n);
    if (Number.isNaN(a)) nan = true;
    else if (a > top) top = a;
  }
  if (top === Infinity) return top;
  if (nan) return NaN;
  if (top === 0) return 0;
  let sum = 0;
  for (const n of v) sum += (n / top) * (n / top);
  return sqrt(sum) * top;
}

function cbrt(x: number) {
  x = +x;
  if (x === 0 || !Number.isFinite(x)) return x;
  const a = abs(x);
  let r = exp(log(a) / 3);
  r -= (r - a / (r * r)) / 3;
  r -= (r - a / (r * r)) / 3;
  return x < 0 ? -r : r;
}

const odd = (f: (a: number) => number) => (x: number) => {
  x = +x;
  if (x === 0 || Number.isNaN(x)) return x;
  return x < 0 ? -f(-x) : f(x);
};

const sinh = odd((a) => {
  if (a >= 20) return exp(a) / 2;
  const e = expm1(a);
  return (e + e / (e + 1)) / 2;
});
const cosh = (x: number) => {
  const e = exp(abs(x));
  return (e + 1 / e) / 2;
};
const tanh = odd((a) => {
  if (a > 20) return 1;
  const e = expm1(2 * a);
  return e / (e + 2);
});
const asinh = odd((a) => (a > 1e8 ? log(a) + LN2 : log1p(a + (a * a) / (1 + sqrt(1 + a * a)))));
const acosh = (x: number) => (x > 1e8 ? log(x) + LN2 : log1p(x - 1 + sqrt(x - 1) * sqrt(+x + 1)));
const atanh = odd((a) => log1p((2 * a) / (1 - a)) / 2);

/** `Math` with the same results in every engine. */
export const fixedMath: Math = Object.freeze({
  E: native.E,
  LN10: native.LN10,
  LN2: native.LN2,
  LOG10E: native.LOG10E,
  LOG2E: native.LOG2E,
  PI: native.PI,
  SQRT1_2: native.SQRT1_2,
  SQRT2: native.SQRT2,
  abs,
  ceil,
  floor,
  trunc,
  sqrt,
  round: native.round,
  sign: native.sign,
  min: native.min,
  max: native.max,
  fround: native.fround,
  imul: native.imul,
  clz32: native.clz32,
  random: () => {
    throw new Error('Math.random is not available. Use ctx.random.');
  },
  sin,
  cos,
  tan,
  asin,
  acos,
  atan,
  atan2,
  exp,
  expm1,
  log,
  log1p,
  log2,
  log10,
  pow,
  hypot,
  cbrt,
  sinh,
  cosh,
  tanh,
  asinh,
  acosh,
  atanh,
  [Symbol.toStringTag]: 'Math',
}) as unknown as Math;

/** Replaces the functions of this realm's `Math`. Only for a fresh sandbox. */
export function fixMath() {
  for (const k of Object.keys(fixedMath)) (native as any)[k] = (fixedMath as any)[k];
}
