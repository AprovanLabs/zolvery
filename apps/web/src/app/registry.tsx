import type { Feature, SlotEntry, Slots } from './features';

const found = import.meta.glob<{ default: Feature }>('../*/index.tsx', { eager: true });
const features = Object.keys(found)
  .sort()
  .map((k) => found[k].default);

// Static paths win over parameters.
export const routes = features
  .flatMap((f) => f.routes ?? [])
  .sort((a, b) => a.path.split(':').length - b.path.split(':').length);

export const sources = features.flatMap((f) => f.sources ?? []);

export function Slot<K extends keyof Slots>({ name, props }: { name: K; props: Slots[K] }) {
  const list = features
    .flatMap((f) => (f.slots?.[name] ?? []) as SlotEntry<K>[])
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return list.map(({ component: C }, i) => <C key={i} {...props} />);
}
