import { SUPPLY, type SupplyBatch, type SupplyDraft, type SupplyGame } from 'zolvery/platform';
import { plural } from '../app/format';

/** Splits a batch into parts small enough to send. */
export function parts(b: SupplyBatch): SupplyBatch[] {
  const out: SupplyBatch[] = [];
  let items: SupplyDraft[] = [];
  let size = 0;
  const flush = () => {
    if (items.length) out.push({ ...b, items });
    items = [];
    size = 0;
  };
  for (const d of b.items) {
    const n = new TextEncoder().encode(JSON.stringify(d)).length;
    // Keep whole days together, and each request short.
    if (
      items.length &&
      items.length % b.per === 0 &&
      (items.length + b.per > 60 || size + n > SUPPLY.bodyBytes / 2)
    )
      flush();
    items.push(d);
    size += n;
  }
  flush();
  return out;
}

export const left = (g: SupplyGame) =>
  g.ahead ? `${plural(g.ahead, 'day')} scheduled` : 'Nothing scheduled';

export const about = (g: SupplyGame) =>
  [left(g), g.waiting ? `${plural(g.waiting, 'item')} to review` : 'Nothing to review'].join(' · ');
