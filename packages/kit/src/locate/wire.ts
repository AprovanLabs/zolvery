// What a game frame and its host say to find things on the board. The host
// asks through the frame's `reveal` channel, and the frame answers with calls.

export const BRIDGE_LOCATE = 'locate';
const ASK = 'zolvery-locate:';

export const LOCATE_LIMITS = {
  /** Things one frame lists. */
  spots: 480,
  groups: 160,
  /** Things followed at once. */
  held: 12,
  label: 100,
  id: 40,
  /** Characters of one list. */
  chars: 60_000,
  /** Characters of one part of it. */
  part: 7000,
  /** Things around the spots that one list reports. */
  around: 200,
  /** Named containers around spots that one list reports. */
  holders: 60,
  /** Farthest coordinate accepted. */
  far: 20_000,
} as const;

/** Kinds of things on screen, by how the kit marks them. */
export const SPOT_KINDS = [
  'cell',
  'place',
  'card',
  'pile',
  'die',
  'key',
  'line',
  'control',
  'thing',
] as const;
export type SpotKind = (typeof SPOT_KINDS)[number];

export const GROUP_KINDS = [
  'grid',
  'free',
  'places',
  'hand',
  'cards',
  'dice',
  'keys',
  'lines',
  'other',
] as const;
export type GroupKind = (typeof GROUP_KINDS)[number];

/** Facts about one thing, as bits. */
export const IS = {
  /** A control, whether or not it can be pressed now. */
  control: 1,
  /** Can be pressed now. */
  live: 2,
  /** Holds something drawn inside it. */
  full: 4,
  /** Marked by the game as a suggestion. */
  hinted: 8,
  /** Face down or spent. */
  down: 16,
  /** The game's own card. */
  own: 32,
  /** Pressed or selected. */
  on: 64,
  /** Takes typed text. */
  field: 128,
} as const;

/** A thing on screen. Coordinates are pixels from the frame's top left. */
export interface Spot {
  kind: SpotKind;
  /** What the kit calls it: a cell's index, a card's code, a die's face, a key. */
  id: string;
  label: string;
  /** Text shown inside, when it differs from the label. */
  text: string;
  /** Index of its group. */
  group: number;
  /** Index of the spot around it, or -1. */
  within: number;
  is: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpotGroup {
  kind: GroupKind;
  label: string;
  /** Columns of a grid. */
  cols: number;
}

/** Everything a frame shows that could be pointed at. */
export interface Sighting {
  w: number;
  h: number;
  groups: SpotGroup[];
  spots: Spot[];
  /** What lies around the spots, sent only when asked for. */
  around?: Around;
}

/** Something drawn outside every spot. */
export interface Beside {
  /** Its text, when short. */
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Around {
  /** Brightness of the page, from 0 to 1. */
  light: number;
  beside: Beside[];
  /** For each group, the box of the board its cells sit on, edges included. */
  boards: ([number, number, number, number] | null)[];
  /** Named containers that hold spots, such as "Bowl 2". */
  holders: Beside[];
  /** For each spot, the corners something is drawn in: bits for top left, top right, bottom left, bottom right. */
  busy: number[];
}

/** Questions whose id starts with this run beside the others. Frames built before it ignore them. */
export const SIDE = 's-';

/** Where one followed thing is now. */
export interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Its own corner radius, or 0 when unknown. */
  r: number;
  /** Degrees it is turned. */
  turn: number;
  /** Brightness around it, from 0 to 1. */
  light: number;
}

export type LocateAsk =
  | { op: 'look'; id: string }
  | { op: 'hold'; id: string; spots: number[] }
  | { op: 'drop'; id: string };

export const askText = (a: LocateAsk) =>
  `${ASK}${a.op}:${a.id}${a.op === 'hold' ? `:${a.spots.join(',')}` : ''}`;

export function readLocate(text: string): LocateAsk | null {
  if (!text.startsWith(ASK)) return null;
  const m = /^(look|hold|drop):((?:s-)?\w{1,12})(?::(\d{1,3}(?:,\d{1,3}){0,11}))?$/.exec(
    text.slice(ASK.length),
  );
  if (!m) return null;
  const [, op, id, list] = m;
  if (op === 'hold') return list ? { op, id, spots: list.split(',').map(Number) } : null;
  return list ? null : { op: op as 'look' | 'drop', id };
}

const box = (b: { x: number; y: number; w: number; h: number }) => [b.x, b.y, b.w, b.h];

export const packSighting = (s: Sighting) =>
  JSON.stringify([
    s.w,
    s.h,
    s.groups.map((g) => [GROUP_KINDS.indexOf(g.kind), g.label, g.cols]),
    s.spots.map((p) => [
      SPOT_KINDS.indexOf(p.kind),
      p.id,
      p.label,
      p.text,
      p.group,
      p.within,
      p.is,
      ...box(p),
    ]),
    ...(s.around
      ? [
          [
            Math.round(s.around.light * 100) / 100,
            s.around.beside.map((b) => [b.text, ...box(b)]),
            s.around.boards.map((b) => b ?? 0),
            s.around.holders.map((b) => [b.text, ...box(b)]),
            s.around.busy.map((b) => b.toString(16)).join(''),
          ],
        ]
      : []),
  ]);

export const packPlaced = (list: (Placed | null)[]) =>
  list.map((p) => (p ? [p.x, p.y, p.w, p.h, p.r, p.turn, Math.round(p.light * 100) / 100] : 0));
