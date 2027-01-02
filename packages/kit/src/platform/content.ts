// What players make inside a game that other players see, so features that
// bring people together can safeguard it. See docs/game-tags.md.
import { hasTables } from '../runtime/manifest';
import type { Manifest } from '../runtime/protocol';
import { playersOf } from './players';

export const PLAYER_CONTENT_KINDS = ['words', 'images'] as const;
export type PlayerContentKind = (typeof PLAYER_CONTENT_KINDS)[number];

/**
 * How freely players make it, least free first. `limited` is put together from
 * pieces the game supplies or words on its list. `free` is whatever a player
 * types or draws by hand.
 */
export const PLAYER_CONTENT_LEVELS = ['limited', 'free'] as const;
export type PlayerContentLevel = (typeof PLAYER_CONTENT_LEVELS)[number];

/** Each kind of content players make in a game. Empty when they make none. */
export type PlayerContent = { [K in PlayerContentKind]?: PlayerContentLevel };

/** The `playerContent` field of a first-party game's `listing.json`. */
export type PlayerContentListing = 'none' | PlayerContent;

const isLevel = (v: unknown): v is PlayerContentLevel =>
  PLAYER_CONTENT_LEVELS.includes(v as PlayerContentLevel);

/** Reads the `playerContent` field of `listing.json`. Throws on anything invalid. */
export function readPlayerContent(v: unknown): PlayerContent {
  if (v === 'none') return {};
  const shape = `playerContent is "none" or an object with ${PLAYER_CONTENT_KINDS.join(' or ')}`;
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(shape);
  const given = v as Record<string, unknown>;
  const keys = Object.keys(given);
  if (!keys.length) throw new Error(shape);
  const extra = keys.find((k) => !PLAYER_CONTENT_KINDS.includes(k as PlayerContentKind));
  if (extra) throw new Error(`Unknown field playerContent.${extra.slice(0, 40)}`);
  const out: PlayerContent = {};
  for (const kind of PLAYER_CONTENT_KINDS) {
    const level = given[kind];
    if (level === undefined) continue;
    if (!isLevel(level))
      throw new Error(`playerContent.${kind} is ${PLAYER_CONTENT_LEVELS.join(' or ')}`);
    out[kind] = level;
  }
  return out;
}

/** The freest player content something accepts. */
export type PlayerContentLimit = 'none' | PlayerContentLevel;

export const isPlayerContentLimit = (v: unknown): v is PlayerContentLimit =>
  v === 'none' || isLevel(v);

/**
 * Whether a game shows what players enter to people they didn't choose. Vote
 * boards do. Tables are reached only by invitation.
 */
const takesEntries = (m: Pick<Manifest, 'boards'>) => m.boards.some((b) => b.kind === 'votes');

/** Whether a first-party game must declare its player content: several people play it, or it takes entries. */
export const needsPlayerContent = (m: Pick<Manifest, 'seats' | 'group' | 'teams' | 'boards'>) =>
  playersOf(m).multiplayer || takesEntries(m);

const within = (c: PlayerContent, most: PlayerContentLimit) =>
  Object.values(c).every(
    (level) =>
      isLevel(level) &&
      PLAYER_CONTENT_LEVELS.indexOf(level) <=
        PLAYER_CONTENT_LEVELS.indexOf(most as PlayerContentLevel),
  );

/**
 * Why a first-party game's declaration won't do, or null. The phone apps take
 * no free content that travels between devices.
 */
export function playerContentProblem(
  m: Manifest,
  { playerContent, app }: { playerContent?: PlayerContent; app?: unknown },
): string | null {
  if (!playerContent)
    return needsPlayerContent(m)
      ? 'listing.json needs playerContent, such as "none" or {"words": "limited"}. See docs/game-tags.md#player-content'
      : null;
  if (app && (hasTables(m) || takesEntries(m)) && !within(playerContent, 'limited'))
    return 'listing.json: leave out app while players send each other free playerContent';
  return null;
}

type Declared = { ownerId: string | null; playerContent?: PlayerContent };

/**
 * What players make in a game that others see. Null when nobody has said, as
 * for every maker's game and for most games played alone.
 */
export const playerContentOf = (g: Declared): PlayerContent | null =>
  g.ownerId === null ? (g.playerContent ?? null) : null;

/**
 * Whether a game is known to hold no player content, or none freer than
 * `most`. False when nobody has said, so safeguards fail closed.
 */
export function playerContentWithin(g: Declared, most: PlayerContentLimit = 'none'): boolean {
  const c = playerContentOf(g);
  return !!c && within(c, most);
}

/**
 * Whether a first-party game shows the public freer content than `most`. One
 * that takes entries without declaring its content does, unless `most` is `free`.
 */
export const publicContentExceeds = (
  g: Declared & { manifest: Pick<Manifest, 'boards'> },
  most: PlayerContentLimit,
): boolean =>
  most !== 'free' &&
  g.ownerId === null &&
  takesEntries(g.manifest) &&
  !playerContentWithin(g, most);
