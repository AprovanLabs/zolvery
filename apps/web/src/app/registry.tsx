import { createContext, type ReactNode, useContext } from 'react';
import type { Actor } from 'zolvery/platform';
import type { Feature, SlotEntry, Slots } from './features';
import { offeredIn, PLATFORM, type Reach, SHELL } from './shell';

const found = import.meta.glob<{ default: Feature }>(['../*/index.tsx', '../../pwa/index.tsx'], {
  eager: true,
});
const all = Object.keys(found)
  .sort()
  .map((k) => found[k].default);
const offered = (x: Reach) => offeredIn(x, SHELL, PLATFORM);
const features = all.filter(offered);

const ordered = <T extends { order?: number }>(list: T[]) =>
  list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

// Static paths win over parameters.
export const routes = features
  .flatMap((f) => f.routes ?? [])
  .filter(offered)
  .sort((a, b) => a.path.split(':').length - b.path.split(':').length);
/** Pages this phone app leaves to the website. */
export const withheld = all.flatMap((f) =>
  (f.routes ?? []).filter((r) => !offered(f) || !offered(r)).map((r) => r.path),
);

export const aliases = features.flatMap((f) => (f.alias ? [f.alias] : []));
export const nav = ordered(features.flatMap((f) => f.nav ?? []));
export const moderation = PLATFORM ? [] : ordered(features.flatMap((f) => f.moderation ?? []));
export const sources = features.flatMap((f) => f.sources ?? []);
/** Games outside the catalog that `player`'s home page offers. */
export const unlisted = async (player: string) =>
  (await Promise.all(features.map((f) => f.unlisted?.(player) ?? []))).flat();
/** Whether any feature offers help in the editor. */
export const assists = async (actor: Actor) =>
  (await Promise.all(features.map((f) => f.assists?.(actor) ?? false))).some(Boolean);
export const Locked = features.find((f) => f.locked)?.locked;
export const watchers = features.flatMap((f) => (f.watch ? [f.watch] : []));

const entries = <K extends keyof Slots>(name: K) =>
  ordered(features.flatMap((f) => (f.slots?.[name] ?? []) as SlotEntry<K>[]).filter(offered));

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
  if (off || bare) return null;
  return entries(name).map(({ component: C }, i) => <C key={i} {...props} />);
}
