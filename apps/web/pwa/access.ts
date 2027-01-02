// Whether offline play is open to whoever last used this device online.
import { type Actor, allowance, can, upgradeName } from 'zolvery/platform';
import { forget, recall, remember } from '../src/app/memory';
import { CLIENT } from '../src/app/shell';
import { LIMITS } from './shared';

// A page opened offline has no session, so the answer is kept. The browser and the
// Android app share storage, and each keeps its own.
const KEY = `offline.locked.${CLIENT?.platform ?? 'web'}${CLIENT?.channel ? '.internal' : ''}`;

/** The plan offline play comes with, while it is closed to this player. */
export function offlineLock(): string | null {
  const v = recall<unknown>(KEY);
  return typeof v === 'string' ? v : null;
}

const MOST = `${KEY}.most`;

/** How many games this player may keep. */
export function mostKept(): number {
  const v = recall<unknown>(MOST);
  return typeof v === 'number' && v > 0 ? Math.min(v, LIMITS.mostKept) : LIMITS.kept;
}

/** Remembers what an online session says. Returns the lock. */
export function noteAccess(actor: Actor): string | null {
  const most = allowance(actor, 'game.saved');
  if (most && most !== LIMITS.kept) remember(MOST, most);
  else forget(MOST);
  const lock = can(actor, 'game.offline') ? null : upgradeName(actor, 'game.offline');
  if (lock) remember(KEY, lock);
  else forget(KEY);
  return lock;
}

export const lockedWords = (plan: string) =>
  `Offline play comes with ${plan}. Connect to the internet to keep playing.`;
