// Rewrites the engine's WebAssembly so that every function call and loop
// iteration in it spends fuel. The interpreter's own interrupt checks miss work done inside builtins,
// such as searching a string or walking a sparse array. Fuel counts that work
// too, and counts it the same on every host.

const bad = (what: string) => new Error(`Cannot meter this engine: ${what}`);

class Reader {
  at: number;
  constructor(
    readonly b: Uint8Array,
    at = 0,
  ) {
    this.at = at;
  }
  byte() {
    if (this.at >= this.b.length) throw bad('truncated');
    return this.b[this.at++];
  }
  skip() {
    while (this.byte() & 0x80);
  }
  u32() {
    let n = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      const c = this.byte();
      n += (c & 0x7f) * 2 ** shift;
      if (!(c & 0x80)) return n;
    }
    throw bad('number');
  }
  name() {
    const n = this.u32();
    this.at += n;
    return String.fromCharCode(...this.b.subarray(this.at - n, this.at));
  }
}

function u32(n: number): number[] {
  const out: number[] = [];
  do {
    const c = n % 128;
    n = Math.floor(n / 128);
    out.push(n ? c | 0x80 : c);
  } while (n);
  return out;
}
function s32(n: number): number[] {
  const out: number[] = [];
  for (;;) {
    const c = n & 0x7f;
    n >>= 7;
    if ((n === 0 && !(c & 0x40)) || (n === -1 && c & 0x40)) return [...out, c];
    out.push(c | 0x80);
  }
}

function concat(parts: (Uint8Array | number[])[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Fuel granted by each refill. */
export const SLICE = 4_000_000;
/**
 * The clock id that asks for more fuel. The engine's `clock_time_get` import
 * doubles as the refill hook, because a new import would renumber every
 * function. Return nonzero to grant another `SLICE`, or 0 to stop the engine.
 */
export const REFILL = 0x7fff;

/** Returns a copy of the engine with fuel metering added. */
export function meter(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const r = new Reader(bytes, 8);
  const sections: { id: number; body: Uint8Array }[] = [];
  while (r.at < bytes.length) {
    const id = r.byte();
    const n = r.u32();
    sections.push({ id, body: bytes.subarray(r.at, r.at + n) });
    r.at += n;
  }
  const find = (id: number) => {
    const s = sections.find((x) => x.id === id);
    if (!s) throw bad(`no section ${id}`);
    const rd = new Reader(s.body);
    return { s, rd, count: rd.u32() };
  };
  const append = ({ s, rd, count }: ReturnType<typeof find>, entry: number[]) => {
    s.body = concat([u32(count + 1), s.body.subarray(rd.at), entry]);
  };

  const types = find(1);
  const arity: number[] = [];
  for (let i = 0; i < types.count; i++) {
    if (types.rd.byte() !== 0x60) throw bad('type');
    const n = types.rd.u32();
    arity.push(n);
    types.rd.at += n;
    const m = types.rd.u32();
    types.rd.at += m;
  }
  const funcs = find(3);
  const params = Array.from({ length: funcs.count }, () => arity[funcs.rd.u32()]);

  const imports = find(2);
  let refill = -1;
  for (let i = 0; i < imports.count; i++) {
    const mod = imports.rd.name();
    const field = imports.rd.name();
    if (imports.rd.byte() !== 0) throw bad('import');
    imports.rd.u32();
    if (mod === 'wasi_snapshot_preview1' && field === 'clock_time_get') refill = i;
  }
  if (refill < 0) throw bad('no refill import');

  const globals = find(6);
  const g = u32(globals.count);
  // A mutable i32 global that starts with one slice.
  append(globals, [0x7f, 1, 0x41, ...s32(SLICE), 0x0b]);

  const get = [0x23, ...g];
  const set = [0x24, ...g];
  // fuel -= cost; if (fuel < 0) fuel = clock_time_get(REFILL, 0, 0) ? SLICE : trap
  const spend = (cost: number[]) => [
    ...get,
    ...cost,
    0x6b,
    ...set,
    ...get,
    0x41,
    0,
    0x48,
    0x04,
    0x40,
    0x41,
    ...s32(REFILL),
    0x42,
    0,
    0x41,
    0,
    0x10,
    ...u32(refill),
    0x45,
    0x04,
    0x40,
    0x00,
    0x0b,
    0x41,
    ...s32(SLICE),
    ...set,
    0x0b,
  ];
  const once = Uint8Array.from(spend([0x41, 1]));
  // 64-bit division is slow, and BigInt conversion loops on it.
  const divides = Uint8Array.from(spend([0x41, 4]));
  // Calls only spend. Any long run passes through a loop, which checks.
  const enter = Uint8Array.from([...get, 0x41, 1, 0x6b, ...set]);
  // Bulk copies and fills cost one unit per 64 bytes. Their length is on top.
  const bulk = (tmp: number) => {
    const t = u32(tmp);
    return Uint8Array.from([0x22, ...t, ...spend([0x20, ...t, 0x41, 6, 0x76])]);
  };

  const code = find(10);
  const parts: (Uint8Array | number[])[] = [u32(code.count)];
  for (let f = 0; f < code.count; f++) {
    const size = code.rd.u32();
    const c = new Reader(code.rd.b.subarray(code.rd.at, code.rd.at + size));
    code.rd.at += size;
    const groups = c.u32();
    const from = c.at;
    let locals = 0;
    for (let i = 0; i < groups; i++) {
      locals += c.u32();
      c.byte();
    }
    const declared = c.b.subarray(from, c.at);
    const body: (Uint8Array | number[])[] = [];
    let start = c.at;
    const insert = (x: Uint8Array) => {
      body.push(c.b.subarray(start, c.at), x);
      start = c.at;
    };
    insert(enter);
    let tmp = false;
    // Open blocks, innermost last. A loop holds the index of its charge in `body`.
    const blocks: number[] = [];
    while (c.at < size) {
      const op = c.byte();
      if (op === 0x03) {
        c.skip();
        insert(once);
        blocks.push(body.length - 1);
      } else if (op === 0x02 || op === 0x04) {
        c.skip();
        blocks.push(-1);
      } else if (op === 0x0b) blocks.pop();
      else if (op >= 0x7f && op <= 0x82) {
        const loop = blocks.findLast((i) => i >= 0);
        if (loop !== undefined) body[loop] = divides;
      } else if (
        op <= 0x01 ||
        op === 0x05 ||
        op === 0x0b ||
        op === 0x0f ||
        op === 0x1a ||
        op === 0x1b ||
        op === 0xd1 ||
        (op >= 0x45 && op <= 0xc4)
      ) {
      } else if (
        op === 0x0c ||
        op === 0x0d ||
        op === 0x10 ||
        (op >= 0x20 && op <= 0x26) ||
        op === 0x3f ||
        op === 0x40 ||
        op === 0x41 ||
        op === 0x42 ||
        op === 0xd2
      )
        c.skip();
      else if (op === 0x0e) {
        for (let n = c.u32(); n >= 0; n--) c.skip();
      } else if (op === 0x11 || (op >= 0x28 && op <= 0x3e)) {
        c.skip();
        c.skip();
      } else if (op === 0x1c) {
        {
          const n = c.u32();
          c.at += n;
        }
      } else if (op === 0x43) c.at += 4;
      else if (op === 0x44) c.at += 8;
      else if (op === 0xd0) c.byte();
      else if (op === 0xfc) {
        const sub = c.u32();
        if (sub > 17) throw bad(`0xfc ${sub}`);
        if (sub === 10 || sub === 11) {
          c.at -= 2;
          tmp = true;
          insert(bulk(params[f] + locals));
          c.at += 2;
        }
        if (sub === 8 || sub === 10 || sub === 12 || sub === 14) {
          c.skip();
          c.skip();
        } else if (sub > 7) c.skip();
      } else throw bad(`opcode 0x${op.toString(16)}`);
    }
    body.push(c.b.subarray(start));
    const whole = concat([u32(groups + (tmp ? 1 : 0)), declared, tmp ? [1, 0x7f] : [], ...body]);
    parts.push(u32(whole.length), whole);
  }
  code.s.body = concat(parts);
  return concat([
    bytes.subarray(0, 8),
    ...sections.flatMap((s) => [[s.id, ...u32(s.body.length)], s.body]),
  ]);
}
