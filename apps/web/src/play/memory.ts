// Small preferences kept on this device. Storage may be unavailable, so failures are ignored.

export function recall<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(`zolvery.${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function remember(key: string, value: unknown) {
  try {
    localStorage.setItem(`zolvery.${key}`, JSON.stringify(value));
  } catch {}
}

export function forget(key: string) {
  try {
    localStorage.removeItem(`zolvery.${key}`);
  } catch {}
}

const RECENT = 6;

export function recentGames(): string[] {
  const r = recall<unknown>('recent');
  return Array.isArray(r) ? r.filter((s): s is string => typeof s === 'string') : [];
}

export const played = (slug: string) =>
  remember('recent', [slug, ...recentGames().filter((s) => s !== slug)].slice(0, RECENT));
