// Decides whether a kept widget game goes on after a deploy.
import { createHash } from 'node:crypto';
import { type MiniHeld, RUNTIME_VERSION, splitSummary, type WidgetGame } from 'zolvery/runtime';

/**
 * What a token holds. Phones keep tokens for as long as a widget stays on a
 * home screen, so add only optional fields and keep reading these.
 */
export interface Sealed extends WidgetGame {
  slug: string;
  /** The digest of the rules this game runs on. */
  rules: string;
  /** The digest of the game's own code alone. Absent in the first tokens. */
  own?: string;
  /** What is half chosen in a mini layout, where `held` stays null. */
  chosen?: MiniHeld;
}

/** Whether an opened token has the shape this server plays. */
export function isSealed(v: unknown): v is Sealed {
  const s = v as Sealed | null;
  const m = s?.match;
  return (
    !!m &&
    typeof s.slug === 'string' &&
    typeof s.rules === 'string' &&
    typeof m.seed === 'string' &&
    Array.isArray(m.seats) &&
    Array.isArray(m.turn) &&
    Number.isInteger(m.seq)
  );
}

/**
 * Names the code a game's author wrote, without the kit compiled beside it,
 * so that a change elsewhere in the kit leaves widget games running. The
 * compiler marks where each file starts. Null for a program without marks.
 */
export function ownDigest(program: string): string | null {
  const parts = splitSummary(program)
    .rules.split(/^(?= {2}\/\/ [a-z]+:)/m)
    .filter((p) => p.startsWith('  // game:'));
  if (!parts.length) return null;
  return createHash('sha256')
    .update(`${RUNTIME_VERSION}\n${parts.join('')}`)
    .digest('hex')
    .slice(0, 32);
}
