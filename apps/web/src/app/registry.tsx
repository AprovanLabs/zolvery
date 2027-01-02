import { createContext, type ReactNode, useContext } from 'react';
import type { Actor } from 'zolvery/platform';
import { SessionContext } from './api';
import type { Feature, SlotEntry, Slots } from './features';
import { admits, PLATFORM, staffed, type WebOnly } from './shell';

const found = import.meta.glob<{ default: Feature }>(['../*/index.tsx', '../../pwa/index.tsx'], {
  eager: true,
});
const all = Object.keys(found)
  .sort()
  .map((k) => found[k].default);
const offered = (x: { webOnly?: boolean }) => !(PLATFORM && x.webOnly);
const features = all.filter(offered);

/** Marks what a feature left out still offers moderators. */
function within<T extends { webOnly?: WebOnly }>(f: Feature, x: T): T {
  if (offered(f) || x.webOnly === 'staff') return x;
  return { ...x, webOnly: true };
}
const kept = (x: { webOnly?: WebOnly }) =>
  !PLATFORM || !x.webOnly || (x.webOnly === 'staff' && staffed(PLATFORM));
const each = <T extends { webOnly?: WebOnly }>(of: (f: Feature) => T[] | undefined) =>
  all.flatMap((f) => (of(f) ?? []).map((x) => within(f, x)));

const ordered = <T extends { order?: number }>(list: T[]) =>
  list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

const everyRoute = each((f) => f.routes);
// Static paths win over parameters. Routes kept for staff are checked when opened.
export const routes = everyRoute
  .filter(kept)
  .sort((a, b) => a.path.split(':').length - b.path.split(':').length);
/** Pages this phone app leaves to the website. */
export const withheld = everyRoute.filter((r) => !kept(r)).map((r) => r.path);

export const aliases = features.flatMap((f) => (f.alias ? [f.alias] : []));
export const nav = ordered(each((f) => f.nav).filter(kept));
export const moderation = staffed(PLATFORM) ? ordered(all.flatMap((f) => f.moderation ?? [])) : [];
export const sources = features.flatMap((f) => f.sources ?? []);
/** Games outside the catalog that `player`'s home page offers. */
export const unlisted = async (player: string) =>
  (await Promise.all(features.map((f) => f.unlisted?.(player) ?? []))).flat();
/** Whether any feature offers help in the editor. */
export const assists = async (actor: Actor) =>
  (await Promise.all(features.map((f) => f.assists?.(actor) ?? false))).some(Boolean);
export const Locked = features.find((f) => f.locked)?.locked;
/** Tells features of a session that arrived. */
export const heard = (s: Parameters<NonNullable<Feature['session']>>[0]) => {
  for (const f of features) f.session?.(s);
};
/** Waits for every feature to admit a match, or null when none needs asking. */
export function admit(...a: Parameters<NonNullable<Feature['admit']>>): Promise<void> | null {
  const asked = features.flatMap((f) => f.admit?.(...a) ?? []);
  return asked.length ? Promise.all(asked).then(() => {}) : null;
}
export const watchers = features.flatMap((f) => (f.watch ? [f.watch] : []));

const entries = <K extends keyof Slots>(name: K) =>
  ordered(each((f) => (f.slots?.[name] ?? []) as SlotEntry<K>[]).filter(kept));

/** Whether any feature fills this slot. */
export const filled = (name: keyof Slots) => entries(name).length > 0;

const Bare = createContext(false);

/** Leaves every slot inside empty, as in a preview of something no server holds. */
export const WithoutSlots = ({ children }: { children: ReactNode }) => (
  <Bare.Provider value>{children}</Bare.Provider>
);

/** `off` hides the slot, as when the app is offline. */
export function Slot<K extends keyof Slots>({
  name,
  props,
  off,
}: {
  name: K;
  props: Slots[K];
  off?: boolean;
}) {
  const bare = useContext(Bare);
  const actor = useContext(SessionContext)?.actor ?? null;
  if (off || bare) return null;
  return entries(name)
    .filter((e) => admits(e.webOnly, actor))
    .map(({ component: C }, i) => <C key={i} {...props} />);
}
