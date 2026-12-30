// Mahjong tiles as short strings, such as '5d' or '1w'.
import type { Random } from '../api';
import { type SetRules, setsAndPair } from './shapes';

type Nine = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';

/** Dots, bamboo, characters, winds, and dragons. */
export type MahjongSuit = 'd' | 'b' | 'c' | 'w' | 'r';

/**
 * Rank then suit: `'5d'` five of dots, `'5b'` bamboo, `'5c'` characters.
 * `'1w'` to `'4w'` are the east, south, west, and north winds.
 * `'1r'`, `'2r'`, `'3r'` are the red, green, and white dragons.
 */
export type MahjongTile =
  `${Nine}${'d' | 'b' | 'c'}` | `${'1' | '2' | '3' | '4'}w` | `${'1' | '2' | '3'}r`;

const MAHJONG_SIZES: Record<string, number> = { d: 9, b: 9, c: 9, w: 4, r: 3 };
const MAHJONG_SUITS: Record<string, string> = { d: 'dots', b: 'bamboo', c: 'characters' };
const MAHJONG_WINDS = ['East', 'South', 'West', 'North'];
const MAHJONG_DRAGONS = ['Red', 'Green', 'White'];

const mahjongRun = (s: string) =>
  Array.from({ length: MAHJONG_SIZES[s] }, (_, i) => `${i + 1}${s}` as MahjongTile);

function standardMahjong() {
  return setsAndPair(
    [mahjongRun('d'), mahjongRun('b'), mahjongRun('c')],
    [...mahjongRun('w'), ...mahjongRun('r')],
  );
}

/** Four sets and a pair, the usual winning hand in mahjong. */
export const MAHJONG: SetRules<MahjongTile> = /* @__PURE__ */ standardMahjong();

/** Checks a value from a player. */
export function isMahjongTile(value: unknown): value is MahjongTile {
  if (typeof value !== 'string' || value.length !== 2) return false;
  const size = MAHJONG_SIZES[value[1]];
  const r = value.charCodeAt(0) - 48;
  return size !== undefined && r >= 1 && r <= size;
}

/** The suit letter of a tile. */
export const mahjongSuit = (t: MahjongTile) => t[1] as MahjongSuit;
/** 1 to 9 in a suit, or the place among winds or dragons. */
export const mahjongRank = (t: MahjongTile) => t.charCodeAt(0) - 48;
/** `'5 of dots'`, `'East wind'`, `'Red dragon'` */
export function mahjongName(t: MahjongTile): string {
  const r = mahjongRank(t);
  if (t[1] === 'w') return `${MAHJONG_WINDS[r - 1]} wind`;
  if (t[1] === 'r') return `${MAHJONG_DRAGONS[r - 1]} dragon`;
  return `${r} of ${MAHJONG_SUITS[t[1]]}`;
}

/** The 136 tiles of a mahjong set, four of each kind. Pass `random` to shuffle them. */
export function mahjongSet(random?: Random, copies = 4): MahjongTile[] {
  const out: MahjongTile[] = [];
  for (let n = 0; n < copies; n++) for (const k of MAHJONG.kinds) out.push(k);
  return random ? random.shuffle(out) : out;
}

/** Reads `'123d 55b 111w'` for tests and setup. Throws on anything else. */
export function parseMahjong(text: string): MahjongTile[] {
  const out: MahjongTile[] = [];
  let held = '';
  for (const ch of text.replace(/[\s,]+/g, '')) {
    if (ch >= '1' && ch <= '9') {
      held += ch;
      continue;
    }
    for (const r of held) {
      if (!isMahjongTile(r + ch)) throw new Error(`"${r}${ch}" is not a mahjong tile`);
      out.push((r + ch) as MahjongTile);
    }
    held = '';
  }
  if (held) throw new Error(`"${held}" needs a suit`);
  return out;
}
