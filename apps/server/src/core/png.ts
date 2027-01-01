// Reads and writes small PNGs with no native code.
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function pngChunk(type: string, data: Buffer) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/**
 * An 8-bit RGB PNG, or RGBA with `alpha`, of rows that each start with their filter byte.
 * Holds nothing else.
 */
export function encodePng(
  width: number,
  height: number,
  rows: Buffer,
  level = 3,
  alpha = false,
): Buffer {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  head[9] = alpha ? 6 : 2;
  return Buffer.concat([
    SIGNATURE,
    pngChunk('IHDR', head),
    pngChunk('IDAT', deflateSync(rows, { level })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function predict(filter: number, a: number, b: number, c: number) {
  switch (filter) {
    case 1:
      return a;
    case 2:
      return b;
    case 3:
      return (a + b) >> 1;
    case 4: {
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }
    default:
      return 0;
  }
}

/**
 * The RGB pixels of a PNG exactly `side` pixels square, laid over white, or
 * null when `data` is anything else. Takes the 8-bit RGB and RGBA kinds that
 * browsers write. Only pixels are read, so metadata and extra bytes are dropped.
 */
export function decodeSquare(data: Buffer, side: number): Buffer | null {
  if (data.length < 8 || !data.subarray(0, 8).equals(SIGNATURE)) return null;
  let at = 8;
  let depth = 0;
  let ended = false;
  const parts: Buffer[] = [];
  while (!ended) {
    if (at + 12 > data.length) return null;
    const length = data.readUInt32BE(at);
    const end = at + 8 + length;
    if (end + 4 > data.length) return null;
    if (crc32(data.subarray(at + 4, end)) !== data.readUInt32BE(end)) return null;
    const type = data.toString('latin1', at + 4, at + 8);
    const body = data.subarray(at + 8, end);
    if (!depth !== (type === 'IHDR')) return null;
    if (type === 'IHDR') {
      if (length !== 13 || body.readUInt32BE(0) !== side || body.readUInt32BE(4) !== side)
        return null;
      // Eight bits, standard compression and filtering, no interlacing.
      if (body[8] !== 8 || body[10] || body[11] || body[12]) return null;
      depth = body[9] === 2 ? 3 : body[9] === 6 ? 4 : 0;
      if (!depth) return null;
    } else if (type === 'IDAT') parts.push(body);
    else if (type === 'IEND') ended = true;
    // Chunks needed to read the picture start with a capital. A palette may come along.
    else if (type !== 'PLTE' && !(data[at + 4] & 0x20)) return null;
    at = end + 4;
  }
  if (!parts.length) return null;

  const stride = side * depth;
  const size = (stride + 1) * side;
  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.concat(parts), { maxOutputLength: size });
  } catch {
    return null;
  }
  if (raw.length !== size) return null;

  const out = Buffer.allocUnsafe(side * side * 3);
  let above = Buffer.alloc(stride);
  let row = Buffer.alloc(stride);
  for (let y = 0, o = 0; y < side; y++) {
    const from = y * (stride + 1);
    const filter = raw[from];
    if (filter > 4) return null;
    for (let i = 0; i < stride; i++) {
      const a = i >= depth ? row[i - depth] : 0;
      const c = i >= depth ? above[i - depth] : 0;
      row[i] = (raw[from + 1 + i] + predict(filter, a, above[i], c)) & 255;
    }
    for (let i = 0; i < stride; i += depth) {
      const alpha = depth === 4 ? row[i + 3] : 255;
      for (let k = 0; k < 3; k++)
        out[o++] =
          alpha === 255 ? row[i + k] : Math.round((row[i + k] * alpha) / 255 + 255 - alpha);
    }
    [above, row] = [row, above];
  }
  return out;
}

/** A PNG of square RGB pixels, filtered row by row so that photos stay small. */
export const encodeSquare = (px: Buffer, side: number): Buffer => encodePixels(px, side, side);

/** The same for RGB pixels of any shape, or RGBA with `alpha`. */
export function encodePixels(px: Buffer, width: number, height: number, alpha = false): Buffer {
  const depth = alpha ? 4 : 3;
  const stride = width * depth;
  const rows = Buffer.alloc((stride + 1) * height);
  const tries = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < height; y++) {
    const from = y * stride;
    let best = 0;
    let least = Infinity;
    for (let f = 0; f < 5; f++) {
      const t = tries[f];
      let cost = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= depth ? px[from + i - depth] : 0;
        const b = y ? px[from + i - stride] : 0;
        const c = y && i >= depth ? px[from + i - stride - depth] : 0;
        const v = (px[from + i] - predict(f, a, b, c)) & 255;
        t[i] = v;
        cost += v < 128 ? v : 256 - v;
      }
      if (cost < least) {
        least = cost;
        best = f;
      }
    }
    rows[y * (stride + 1)] = best;
    tries[best].copy(rows, y * (stride + 1) + 1);
  }
  return encodePng(width, height, rows, 6, alpha);
}

/** Square RGB pixels as one deflated stream, which `unpackPixels()` reads with no decoding. */
export const packPixels = (px: Buffer): Buffer => deflateSync(px);

/**
 * The pixels of a square `side` pixels wide that `packPixels()` stored, with
 * `depth` bytes each or else `other`. Throws on anything else.
 */
export function unpackPixels(data: Buffer, side: number, depth = 3, other = depth): Buffer {
  const size = side * side;
  const px = inflateSync(data, { maxOutputLength: size * depth });
  if (px.length !== size * depth && px.length !== size * other)
    throw new Error('Wrong number of pixels');
  return px;
}

/** For each pixel along an edge, the source pixels it covers and how much of each. */
function coverage(side: number, to: number) {
  const k = side / to;
  return Array.from({ length: to }, (_, i) => {
    const [lo, hi] = [i * k, (i + 1) * k];
    const first = Math.floor(lo);
    const weights: number[] = [];
    for (let j = first; j < Math.min(side, Math.ceil(hi)); j++)
      weights.push((Math.min(hi, j + 1) - Math.max(lo, j)) / k);
    return { first, weights };
  });
}

/** Room for the rows `resizeSquare()` works on, kept so that resizing needs little new memory. */
let spare = new Float32Array(0);
/** Most numbers kept that way. */
const SPARE = 16 * 1024;

/**
 * Square RGB pixels averaged over the area each new pixel covers, at side `to`.
 * With a larger `depth`, pixels whose colors are already multiplied by their alpha.
 * Writes into `into` when given.
 */
export function resizeSquare(
  px: Buffer,
  side: number,
  to: number,
  depth = 3,
  into?: Buffer,
): Buffer {
  if (to === side) {
    if (!into) return px;
    px.copy(into);
    return into;
  }
  const cover = coverage(side, to);
  const stride = to * depth;
  const need = stride * 2;
  if (spare.length < need && need <= SPARE) spare = new Float32Array(need);
  const room = need <= SPARE ? spare : new Float32Array(need);
  const wide = room.subarray(0, stride);
  const row = room.subarray(stride, need);
  let at = -1;
  // Across for one source row, then down.
  const across = (y: number) => {
    if (at === y) return;
    at = y;
    wide.fill(0);
    for (let x = 0; x < to; x++) {
      const { first, weights } = cover[x];
      const o = x * depth;
      for (let j = 0; j < weights.length; j++) {
        const i = (y * side + first + j) * depth;
        for (let c = 0; c < depth; c++) wide[o + c] += px[i + c] * weights[j];
      }
    }
  };
  const out = into ?? Buffer.allocUnsafe(to * stride);
  for (let y = 0; y < to; y++) {
    const { first, weights } = cover[y];
    row.fill(0);
    for (let j = 0; j < weights.length; j++) {
      across(first + j);
      for (let n = 0; n < stride; n++) row[n] += wide[n] * weights[j];
    }
    for (let n = 0; n < stride; n++) out[y * stride + n] = Math.min(255, Math.round(row[n]));
  }
  return out;
}
