// Reads from a mini view what each target is, for finding it on the full board.
import { cardName } from '../play/cards';
import { dominoName } from '../play/dominoes';
import {
  type Cell,
  EDGE,
  type Face,
  INNER,
  type MiniShown,
  type Part,
  PER_PILE,
  SPAN,
} from '../runtime/mini/check';
import type { MiniDescription, MiniThing } from '../runtime/mini/describe';

export type TargetKind =
  'cell' | 'line' | 'card' | 'pile' | 'die' | 'key' | 'choice' | 'player' | 'spot';

export interface Target {
  t: number;
  /** Index of its part. */
  part: number;
  /** Index inside its part. */
  j: number;
  kind: TargetKind;
  label: string;
  aliases: string[];
  /** Whether some move uses it. */
  live: boolean;
  /** True when the game gave no label. */
  guessed: boolean;
  /** Whether a move can start on it. */
  first: boolean;
  /** A playing card's or domino's code. */
  code?: string;
  /** The usual name of that card. */
  name?: string;
  /** A key's characters, or the short text written on the target. */
  text?: string;
  /** A die's face. */
  face?: number;
  /** Whether a cell holds a piece. */
  full?: boolean;
  /** Center in the part's own drawing, each from 0 to 1. */
  at?: [number, number];
  /** Row and column as drawn. */
  rc?: [number, number];
}

export interface TargetPart {
  kind: Part['kind'];
  label: string;
  rows?: number;
  cols?: number;
  /** Cells in all, hidden ones included. */
  size: number;
  /** How many things each group holds, when their order matters. */
  sizes?: number[];
  targets: Target[];
}

const codeOf = (f: Face | null | undefined): Partial<Target> => {
  if (!f || f.back) return {};
  if (f.card) return { code: f.card, name: cardName(f.card) };
  if (f.domino) return { code: f.domino, name: dominoName(f.domino) };
  return f.label ? { text: f.label } : {};
};

const cellOf = (c: Cell | null | undefined): Partial<Target> => {
  const p = c?.faint ? undefined : c?.piece;
  const text = p?.label ?? c?.text;
  return {
    full: !!p,
    ...(text ? { text } : {}),
  };
};

/** Every target of a mini view, by part. */
export function targetsOf(s: MiniShown, d: MiniDescription): TargetPart[] {
  const things = new Map<number, MiniThing>();
  for (const g of d.groups)
    for (const x of g.things) if (x.target !== undefined) things.set(x.target, x);
  const firsts = new Set<number>();
  for (const t of s.taps) if (t.move && t.path.length) firsts.add(t.path[0]);
  for (const p of s.picks) for (const t of p.from) firsts.add(t);

  return s.parts.map((p, i): TargetPart => {
    const targets: Target[] = [];
    const add = (j: number, kind: TargetKind, more: Partial<Target> = {}) => {
      const t = i * SPAN + j;
      const x = things.get(t);
      if (!x) return;
      targets.push({
        t,
        part: i,
        j,
        kind,
        label: x.label,
        aliases: x.aliases ?? [],
        live: !!x.live,
        guessed: !!x.guessed,
        first: firsts.has(t),
        ...more,
      });
    };
    const out: TargetPart = { kind: p.kind, label: d.groups[i]?.label ?? '', size: 0, targets };
    switch (p.kind) {
      case 'grid': {
        const n = p.cells.length;
        Object.assign(out, { rows: p.rows, cols: p.cols, size: n });
        p.cells.forEach((c, j) => {
          const k = p.flip ? n - 1 - j : j;
          const rc: [number, number] = [Math.floor(k / p.cols), k % p.cols];
          add(j, 'cell', {
            ...cellOf(c),
            rc,
            at: [(rc[1] + 0.5) / p.cols, (rc[0] + 0.5) / p.rows],
          });
        });
        break;
      }
      case 'track': {
        out.size = p.cells.length;
        const at = (j: number): [number, number] => {
          const [x, y] = p.at[j] ?? [0, 0];
          const u = x / (p.width || 1);
          const v = y / (p.height || 1);
          return p.flip ? [1 - u, 1 - v] : [u, v];
        };
        p.cells.forEach((c, j) => {
          add(j, 'cell', { ...cellOf(c), at: at(j) });
        });
        p.links.forEach(([a, b], e) => {
          const [A, B] = [at(a), at(b)];
          add(EDGE + e, 'line', { at: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2] });
        });
        break;
      }
      case 'hand':
        p.cards.forEach((f, j) => {
          add(j, 'card', codeOf(f));
        });
        break;
      case 'table':
        p.piles.forEach((q, j) => {
          const cards = q.cards ?? (q.card ? [q.card] : []);
          add(j, 'pile', {
            ...codeOf(cards[cards.length - 1]),
            ...(q.label ? { text: q.label } : {}),
          });
          (q.cards ?? []).forEach((f, m) => {
            add(INNER + j * PER_PILE + m, 'card', codeOf(f));
          });
        });
        break;
      case 'dice':
        p.dice.forEach((v, j) => {
          add(j, 'die', { face: v });
        });
        break;
      case 'keys':
        p.keys.forEach((k, j) => {
          add(j, 'key', { text: k.key });
        });
        break;
      case 'choices':
        p.items.forEach((c, j) => {
          add(j, 'choice', { text: c.label });
        });
        break;
      case 'roster':
        p.players.forEach((_, j) => {
          add(j, 'player');
        });
        break;
      case 'scene':
        p.spots.forEach(({ r: [x, y, w, h] }, j) => {
          add(j, 'spot', { at: [(x + w / 2) / (p.width || 1), (y + h / 2) / (p.height || 1)] });
        });
        break;
      case 'groups':
        if (p.ordered) out.sizes = p.groups.map((g) => g.size);
        p.items.forEach((x, j) => {
          add(j, 'spot', { text: x.label });
        });
        break;
      default:
        // Kinds of parts added later are found by their words.
        for (const t of things.keys()) if (Math.floor(t / SPAN) === i) add(t - i * SPAN, 'spot');
    }
    out.size ||= targets.length;
    return out;
  });
}

/** The part a target belongs to. */
export const partOf = (t: number) => Math.floor(t / SPAN);
