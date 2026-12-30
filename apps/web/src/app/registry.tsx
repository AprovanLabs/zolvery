import type { Feature, SlotEntry, Slots } from './features';

const found = import.meta.glob<{ default: Feature }>('../*/index.tsx', { eager: true });
const features = Object.keys(found)
  .sort()
  .map((k) => found[k].default);

const ordered = <T extends { order?: number }>(list: T[]) =>
  list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

// Static paths win over parameters.
export const routes = features
  .flatMap((f) => f.routes ?? [])
  .sort((a, b) => a.path.split(':').length - b.path.split(':').length);

export const nav = ordered(features.flatMap((f) => f.nav ?? []));
export const sources = features.flatMap((f) => f.sources ?? []);

const entries = <K extends keyof Slots>(name: K) =>
  ordered(features.flatMap((f) => (f.slots?.[name] ?? []) as SlotEntry<K>[]));

/** Whether any feature fills this slot. */
export const filled = (name: keyof Slots) => entries(name).length > 0;

export function Slot<K extends keyof Slots>({ name, props }: { name: K; props: Slots[K] }) {
  return entries(name).map(({ component: C }, i) => <C key={i} {...props} />);
}
