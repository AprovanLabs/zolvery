// Asks a game frame what it shows and where. The host takes answers only for
// the question it asked last, and only in bounded numbers and words.
import type { Outcome } from '../api';
import { BRIDGE_NAMESPACE, type BridgeCall } from '../runtime/bridge';
import {
  type Around,
  askText,
  type Beside,
  BRIDGE_LOCATE,
  GROUP_KINDS,
  LOCATE_LIMITS as L,
  type Placed,
  SIDE,
  type Sighting,
  SPOT_KINDS,
  type Spot,
  type SpotGroup,
} from './wire';

export type {
  Around,
  Beside,
  GroupKind,
  Placed,
  Sighting,
  Spot,
  SpotGroup,
  SpotKind,
} from './wire';
export { GROUP_KINDS, IS, LOCATE_LIMITS, SPOT_KINDS } from './wire';

const num = (v: unknown, lo: number = -L.far, hi: number = L.far): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const int = (v: unknown, lo: number, hi: number): v is number =>
  num(v, lo, hi) && Number.isInteger(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const row = (v: unknown, n: number): v is unknown[] => Array.isArray(v) && v.length === n;

const rect = (v: unknown[]): v is [number, number, number, number] =>
  v.length === 4 && num(v[0]) && num(v[1]) && num(v[2], 0) && num(v[3], 0);

function readBeside(bs: unknown, most: number): Beside[] | null {
  if (!Array.isArray(bs) || bs.length > most) return null;
  const out: Beside[] = [];
  for (const b of bs) {
    if (!row(b, 5) || !str(b[0], L.id)) return null;
    const r = b.slice(1);
    if (!rect(r)) return null;
    out.push({ text: b[0], x: r[0], y: r[1], w: r[2], h: r[3] });
  }
  return out;
}

function readAround(raw: unknown, groups: number, spots: number): Around | null {
  if (!row(raw, 5)) return null;
  const [light, bs, boards, hs, busy] = raw;
  if (!num(light, 0, 1) || !row(boards, groups)) return null;
  if (typeof busy !== 'string' || busy.length !== spots || /[^0-9a-f]/.test(busy)) return null;
  const beside = readBeside(bs, L.around);
  const holders = readBeside(hs, L.holders);
  if (!beside || !holders) return null;
  const out: Around['boards'] = [];
  for (const b of boards) {
    if (b === 0) out.push(null);
    else if (row(b, 4) && rect(b)) out.push(b);
    else return null;
  }
  return { light, beside, boards: out, holders, busy: [...busy].map((c) => parseInt(c, 16)) };
}

/** Rebuilds a frame's list, or null when any of it is malformed. */
export function readSighting(text: string): Sighting | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!row(raw, 4) && !row(raw, 5)) return null;
  const [w, h, gs, ps, ar] = raw;
  if (!num(w, 0) || !num(h, 0) || !Array.isArray(gs) || !Array.isArray(ps)) return null;
  if (gs.length > L.groups || ps.length > L.spots) return null;
  const groups: SpotGroup[] = [];
  for (const g of gs) {
    if (!row(g, 3)) return null;
    const [k, label, cols] = g;
    if (!int(k, 0, GROUP_KINDS.length - 1) || !str(label, L.label) || !int(cols, 0, 1000))
      return null;
    groups.push({ kind: GROUP_KINDS[k], label, cols });
  }
  const spots: Spot[] = [];
  for (const p of ps) {
    if (!row(p, 11)) return null;
    const [k, id, label, said, group, within, is, x, y, pw, ph] = p;
    if (
      !int(k, 0, SPOT_KINDS.length - 1) ||
      !str(id, L.id) ||
      !str(label, L.label) ||
      !str(said, L.label) ||
      !int(group, 0, groups.length - 1) ||
      !int(within, -1, spots.length - 1) ||
      !int(is, 0, 255) ||
      !num(x) ||
      !num(y) ||
      !num(pw, 0) ||
      !num(ph, 0)
    )
      return null;
    spots.push({
      kind: SPOT_KINDS[k],
      id,
      label,
      text: said,
      group,
      within,
      is,
      x,
      y,
      w: pw,
      h: ph,
    });
  }
  if (ar === undefined) return { w, h, groups, spots };
  const around = readAround(ar, groups.length, spots.length);
  return around && { w, h, groups, spots, around };
}

export function readPlaced(raw: unknown, n: number): (Placed | null)[] | null {
  if (!row(raw, n)) return null;
  const out: (Placed | null)[] = [];
  for (const p of raw) {
    if (p === 0) {
      out.push(null);
      continue;
    }
    if (!row(p, 7)) return null;
    const [x, y, w, h, r, turn, light] = p;
    if (!num(x) || !num(y) || !num(w, 0) || !num(h, 0) || !num(r, 0) || !num(turn, -360, 360))
      return null;
    if (!num(light, 0, 1)) return null;
    out.push({ x, y, w, h, r, turn, light });
  }
  return out;
}

/** What a feature may ask of one frame. */
export interface FrameLocator {
  /** What the frame shows now, or null when it can't say in time. */
  look(ms: number): Promise<Sighting | null>;
  /** Follows some things of the last list until the returned function is called. */
  hold(spots: number[], tell: (at: (Placed | null)[]) => void): () => void;
  /**
   * A second line of questions that leaves the first alone. Its lists say
   * what lies around the spots, and it follows each thing's whole box.
   */
  side?: FrameLocator;
}

const NO: Outcome = { ok: false, reason: 'Nothing was asked for' };

/** One line of questions to a frame. */
function lane(reveal: (text: string) => void, prefix: string) {
  let n = 0;
  let open: {
    id: string;
    text: string;
    seen: number;
    done?: (s: Sighting | null) => void;
    held?: { n: number; tell: (at: (Placed | null)[]) => void };
  } | null = null;

  const take = ({ id, at, part, last, failed, boxes }: Record<string, unknown>): Outcome => {
    if (!open || id !== open.id) return NO;
    if (boxes !== undefined) {
      const got = open.held && readPlaced(boxes, open.held.n);
      if (!got) return NO;
      open.held!.tell(got);
      return { ok: true };
    }
    if (!open.done) return NO;
    if (failed === true) {
      open.done(null);
      return { ok: true };
    }
    if (
      at !== open.text.length ||
      !str(part, L.part) ||
      !part ||
      open.text.length + part.length > L.chars
    ) {
      open.done(null);
      return NO;
    }
    open.text += part;
    if (last === true) {
      const s = readSighting(open.text);
      open.text = '';
      open.seen = s?.spots.length ?? 0;
      open.done(s);
    }
    return { ok: true };
  };

  const drop = () => {
    if (!open) return;
    const was = open;
    was.done?.(null);
    open = null;
    if (was.held) reveal(askText({ op: 'drop', id: was.id }));
  };

  const locator: FrameLocator = {
    look(ms) {
      drop();
      return new Promise((resolve) => {
        const id = `${prefix}${++n}`;
        const timer = setTimeout(() => done(null), ms);
        const done = (s: Sighting | null) => {
          clearTimeout(timer);
          if (open?.id === id) {
            open.done = undefined;
            if (!s) open = null;
          }
          resolve(s);
        };
        open = { id, text: '', seen: 0, done };
        reveal(askText({ op: 'look', id }));
      });
    },
    hold(spots, tell) {
      const o = open;
      if (
        !o ||
        o.done ||
        !spots.length ||
        spots.length > L.held ||
        !spots.every((i) => int(i, 0, o.seen - 1))
      )
        return () => {};
      const held = { n: spots.length, tell };
      o.held = held;
      reveal(askText({ op: 'hold', id: o.id, spots }));
      return () => {
        if (open === o && o.held === held) drop();
      };
    },
  };

  return {
    locator,
    take,
    close() {
      open?.done?.(null);
      open = null;
    },
  };
}

/** Host side for one frame. */
export function locateBridge(next: BridgeCall, reveal: (text: string) => void) {
  const main = lane(reveal, '');
  const side = lane(reveal, SIDE);
  return {
    ...main.locator,
    side: side.locator,
    call: ((namespace, operation, args) => {
      if (namespace !== BRIDGE_NAMESPACE || operation !== BRIDGE_LOCATE)
        return next(namespace, operation, args);
      const a = (args ?? {}) as Record<string, unknown>;
      return (typeof a.id === 'string' && a.id.startsWith(SIDE) ? side : main).take(a);
    }) as BridgeCall,
    close() {
      main.close();
      side.close();
    },
  };
}
