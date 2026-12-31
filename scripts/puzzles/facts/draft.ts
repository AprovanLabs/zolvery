// Turns facts into items for review.
import type { SupplyDraft, SupplySource } from '../../../packages/kit/src/platform/supply';
import { creditOf, type Fact } from './bank';

export type Draft = SupplyDraft;

/** Links a reviewer can open for these facts, without repeats. */
export function sourcesOf(...facts: Fact[]): SupplySource[] {
  const out: SupplySource[] = [];
  const add = (label: string, url?: string) => {
    if (url && out.length < 4 && !out.some((s) => s.url === url))
      out.push({ label: label.slice(0, 80), url });
  };
  for (const f of facts) add(creditOf(f), f.url);
  for (const f of facts) add('Wikipedia', f.confirm);
  return out;
}
