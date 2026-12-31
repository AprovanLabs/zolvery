// Words for counts, lists, and spans of time.

export const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const list = new Intl.ListFormat('en', { type: 'conjunction' });

export const plural = (n: number, word: string, many = `${word}s`) =>
  `${number.format(n)} ${n === 1 ? word : many}`;

/** "Ada, Bo, and Cy" */
export const names = (all: readonly string[]) => list.format(all);

/** "March 3, 2027" */
export const fullDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

/** "Mar 3" */
export const shortDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function ago(at: number, now = Date.now()) {
  const min = Math.round((now - at) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return new Date(at).toLocaleDateString();
}

/** "6h 12m" or "12m". */
export function timeLeft(ms: number): string {
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  const h = Math.floor(mins / 60);
  return h ? `${h}h ${mins % 60}m` : `${mins}m`;
}
