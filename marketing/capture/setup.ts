// Match setup shared by the browser harness and the offline simulator, so a seed gives the same deal in both.
import * as R from 'zolvery/runtime';

export const NAMES = ['Maya', 'Theo', 'Priya', 'Sam', 'June', 'Omar', 'Lena', 'Kai', 'Rosa', 'Dev', 'Nina', 'Eli'];

export function executor() {
  const cache = new Map<string, any>();
  return {
    run(p: string, args: any[]) {
      let f = cache.get(p);
      if (!f) { const keep = globalThis.console; f = (0, eval)(p); globalThis.console = keep; cache.set(p, f); }
      return JSON.parse(JSON.stringify(f(...JSON.parse(JSON.stringify(args)))));
    },
  } as any;
}

export async function config(slug: string, m: any, o: any) {
  const count = o.count ?? (m.group ? 1 : Math.max(m.seats.min, Math.min(2, m.seats.max)));
  const names = o.names ?? NAMES;
  const day = o.day ?? '2027-01-01';
  const cfg: any = {
    // `preview` repeats the seed the editor showed. `seedKey` shares a deal between two games.
    seed: o.preview ? await R.deriveSeed('zolvery-preview', o.preview, o.daily ? day : '') : await R.deriveSeed('zolvery-launch', o.seedKey ?? slug, String(o.seed ?? 1)),
    day,
    seats: Array.from({ length: count }, (_, i) => ({ name: o.keepYou && i === 0 ? 'You' : names[i], bot: i === 0 || o.shared ? null : (o.level ?? 'medium') })),
    settings: R.resolveSettings(m.settings, o.settings ?? {}),
    daily: !!o.daily,
  };
  if (o.content) cfg.content = o.content;
  if (o.group) cfg.group = o.group;
  else if (m.group) cfg.group = { players: names.slice(0, Math.max(m.group.min, m.group.start)) };
  return cfg;
}
