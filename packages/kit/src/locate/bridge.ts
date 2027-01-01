// Asks a game frame what it shows and where. The host takes answers only for
// the question it asked last, and only in bounded numbers and words.
import type { Outcome } from '../api';
import { BRIDGE_NAMESPACE, type BridgeCall } from '../runtime/bridge';
import {
  askText,
  BRIDGE_LOCATE,
  GROUP_KINDS,
  LOCATE_LIMITS as L,
  type Placed,
  type Sighting,
  SPOT_KINDS,
  type Spot,
  type SpotGroup,
} from './wire';

export type { GroupKind, Placed, Sighting, Spot, SpotGroup, SpotKind } from './wire';
export { GROUP_KINDS, IS, LOCATE_LIMITS, SPOT_KINDS } from './wire';

const num = (v: unknown, lo: number = -L.far, hi: number = L.far): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const int = (v: unknown, lo: number, hi: number): v is number =>
  num(v, lo, hi) && Number.isInteger(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const row = (v: unknown, n: number): v is unknown[] => Array.isArray(v) && v.length === n;

/** Rebuilds a frame's list, or null when any of it is malformed. */
export function readSighting(text: string): Sighting | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!row(raw, 4)) return null;
  const [w, h, gs, ps] = raw;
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
  return { w, h, groups, spots };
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
}

const NO: Outcome = { ok: false, reason: 'Nothing was asked for' };

/** Host side for one frame. */
export function locateBridge(next: BridgeCall, reveal: (text: string) => void) {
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
        const id = String(++n);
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
    ...locator,
    call: ((namespace, operation, args) =>
      namespace === BRIDGE_NAMESPACE && operation === BRIDGE_LOCATE
        ? take(args ?? {})
        : next(namespace, operation, args)) as BridgeCall,
    close() {
      open?.done?.(null);
      open = null;
    },
  };
}
