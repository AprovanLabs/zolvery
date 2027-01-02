// Notes what went wrong while a single-game take was recorded, for the checks in compose/checks.mjs.
import type { Cap } from './lib';

export const STRAY = String.raw`\b(bot|player ?\d|undefined|NaN|\[object Object\]|loading|something went wrong|lorem|TODO|example\.com)\b`;

/** Collects page errors, timeouts, and stray text inside the crop. */
export function watch(c: Cap) {
  const seen = new Set<string>();
  const log = console.error;
  console.error = (...a: any[]) => {
    const line = a.join(' ');
    if (line.startsWith(c.slug + ' ') && /pageerror|timed out| rules | frame | stop /.test(line)) seen.add(`capture: ${line.replace(c.slug + ' ', '').slice(0, 120)}`);
    log(...a);
  };
  return {
    async look() {
      const hits: string[] = await c.fev(([clip, src]: any) => {
        const re = new RegExp(src, 'i'), out: string[] = [];
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const m = re.exec(n.textContent ?? ''), e = n.parentElement;
          if (!m || !e || e.closest('style,script,title')) continue;
          if (!(e as any).checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
          const r = document.createRange(); r.selectNodeContents(n);
          const b = r.getBoundingClientRect();
          if (b.width < 4 || b.height < 4) continue;
          const x = b.x + b.width / 2, y = b.y + b.height / 2;
          if (x > clip.x && x < clip.x + clip.width && y > clip.y && y < clip.y + clip.height) out.push(n.textContent!.trim().slice(0, 60));
        }
        return out;
      }, [c.clip, STRAY]).catch(() => []);
      for (const h of hits) seen.add(`the game shows "${h}"`);
    },
    seen: () => [...seen].slice(0, 5),
    stop: () => { console.error = log; },
  };
}
