// How features reach the moderation page.
import type { ModerationArea } from './features';

/** The address of one area of the moderation page. */
export const moderationPath = (area: ModerationArea = 'reports') =>
  area === 'reports' ? '/moderation' : `/moderation/${area}`;

const listeners = new Set<() => void>();
/** Counts again what waits in each area, after a moderator changed it. */
let soon: ReturnType<typeof setTimeout> | undefined;
export const recount = () => {
  clearTimeout(soon);
  soon = setTimeout(() => {
    for (const l of listeners) l();
  }, 400);
};
export const onRecount = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
