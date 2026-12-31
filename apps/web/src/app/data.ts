// Data files games keep outside their bundles.
import { dataBase, type Json, type LoadData } from 'zolvery/runtime';

/** Characters of loaded data kept on the page. */
const KEPT = 2 * 1024 * 1024;
const kept = new Map<string, { value: Promise<Json>; size: number }>();
let size = 0;

async function get(url: string) {
  const res = await fetch(url, { credentials: 'omit' }).catch(() => null);
  if (!res?.ok) throw new Error("This game couldn't be downloaded. Check your connection.");
  return res.text();
}

/** Loads the data of the game whose rules or frame are at `address`. */
export function gameDataAt(address: string): LoadData | null {
  const base = dataBase(address);
  if (!base) return null;
  return (key) => {
    const url = `${base}/data/${key}`;
    const hit = kept.get(url);
    if (hit) return hit.value;
    const entry = { value: Promise.resolve<Json>(null), size: 0 };
    entry.value = get(url).then(
      (text) => {
        if (kept.get(url) === entry) {
          entry.size = text.length;
          size += text.length;
          for (const [k, e] of kept) {
            if (size <= KEPT) break;
            if (k === url) continue;
            kept.delete(k);
            size -= e.size;
          }
        }
        return JSON.parse(text) as Json;
      },
      (e) => {
        if (kept.get(url) === entry) kept.delete(url);
        throw e;
      },
    );
    kept.set(url, entry);
    return entry.value;
  };
}
